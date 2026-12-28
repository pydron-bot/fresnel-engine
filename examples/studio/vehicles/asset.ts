import {
  buildVehicle,
  clampVehicleMeasures,
  getPreset,
  VEHICLE_PRESET_MAP,
  rollVehicleMeasures,
  type VehicleKind,
  type VehicleMeasures,
  type VehicleLook,
  type VehicleLod,
} from '../../../src/experimental/vehicles';
import { hasCloseBody } from '../../../src/experimental/vehicles/closeSpline/closeVehicles';
import { parseGlb } from '../../../src/experimental/glb';
import { packGlb } from '../modelGlb';
export type Design = {
  kind: VehicleKind;
  look: VehicleLook;
  measures: VehicleMeasures;
  trimHex: number;
  dirt: number;
};
export function start(kind: VehicleKind, look: VehicleLook = 'realistic'): Design {
  return {
    kind,
    look,
    measures: clampVehicleMeasures(kind, {}, look),
    trimHex: look === 'realistic' ? 0x1a1e24 : 0x22262e,
    dirt: 0,
  };
}
export function roll(d: Design, locks: ReadonlySet<keyof VehicleMeasures>, seed: number): Design {
  const m = rollVehicleMeasures(d.kind, seed, d.look);
  for (const key of locks) m[key] = d.measures[key];
  const measures = clampVehicleMeasures(d.kind, m, d.look);
  // A locked wheelbase, for example, may rule out a shorter body.
  for (const key of locks) if (measures[key] !== d.measures[key]) return d;
  return { ...d, measures };
}
export function levels(kind: VehicleKind): VehicleLod[] {
  return hasCloseBody(kind) ? ['close', 'near', 'far'] : ['near', 'far'];
}
export function view(d: Design, lod: VehicleLod) {
  const v = buildVehicle(d.kind, d.measures, { look: d.look, trimHex: d.trimHex, lod });
  if (d.dirt) {
    const { positions: p, colors: c } = v.combined;
    for (let i = 0; i < c.length; i += 3) {
      const h = p[i + 1] / (d.measures.wheelRadius * 3);
      const amount =
        d.dirt *
        Math.max(0, 1 - h) *
        (0.75 + 0.22 * Math.sin(p[i + 2] * 43 + Math.sin(p[i] * 94) + d.measures.seed));
      for (let k = 0; k < 3; k++) c[i + k] += ([0.28, 0.19, 0.115][k] - c[i + k]) * amount;
    }
  }
  return v;
}
export function readVehicle(bytes: ArrayBuffer): Design {
  const doc = parseGlb(bytes).doc as { asset?: { extras?: { fresnelVehicle?: Design & { version: number } } } };
  const data = doc.asset?.extras?.fresnelVehicle;
  const bad = () => Error('Choose a GLB saved by the vehicle designer.');
  if (
    !data ||
    data.version !== 1 ||
    !VEHICLE_PRESET_MAP.has(data.kind) ||
    !['realistic', 'curbside'].includes(data.look) ||
    !data.measures
  )
    throw bad();
  const { kind, look, trimHex, dirt } = data;
  const m = data.measures;
  for (const k of Object.keys(getPreset(kind).measures) as (keyof VehicleMeasures)[])
    if (!Number.isFinite(m[k])) throw bad();
  for (const n of [trimHex, m.paintHex, m.secondaryHex])
    if (!Number.isInteger(n) || n < 0 || n > 0xffffff) throw bad();
  if (!Number.isFinite(dirt) || dirt < 0 || dirt > 1 || !Number.isSafeInteger(m.seed)) throw bad();
  return { kind, look, trimHex, dirt, measures: clampVehicleMeasures(kind, m, look) };
}
export function vehicleGlb(d: Design) {
  const parts: Uint8Array[] = [],
    bufferViews: { buffer: number; byteOffset: number; byteLength: number }[] = [],
    accessors: object[] = [];
  let size = 0;
  function add(data: Float32Array | Uint32Array, box = false) {
    const bufferView = parts.length;
    parts.push(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    bufferViews.push({ buffer: 0, byteOffset: size, byteLength: data.byteLength });
    size += data.byteLength;
    const range = box
      ? { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }
      : undefined;
    if (range)
      for (let i = 0; i < data.length; i++) {
        const k = i % 3;
        range.min[k] = Math.min(range.min[k], data[i]);
        range.max[k] = Math.max(range.max[k], data[i]);
      }
    const index = data instanceof Uint32Array;
    return (
      accessors.push({
        bufferView,
        componentType: index ? 5125 : 5126,
        type: index ? 'SCALAR' : 'VEC3',
        count: index ? data.length : data.length / 3,
        ...range,
      }) - 1
    );
  }
  const all = levels(d.kind).map((lod) => view(d, lod));
  const nodes = all.map(({ lod, metadata, lamps }, mesh) => ({
    name: getPreset(d.kind).label + ' · ' + lod,
    mesh,
    extras: { lod, lamps, ...metadata },
    extensions: mesh === 0 ? { MSFT_lod: { ids: all.slice(1).map((_, i) => i + 1) } } : undefined,
  }));
  const meshes = all.map(({ combined: m }) => ({
    primitives: [
      {
        attributes: { POSITION: add(m.positions, true), NORMAL: add(m.normals), COLOR_0: add(m.colors) },
        indices: add(m.indices),
        material: 0,
      },
    ],
  }));
  const { metadata, lamps } = all[0];
  const fresnelVehicle = { version: 1, ...d, levels: all.map((v) => v.lod), ...metadata, lamps };
  return packGlb(
    {
      asset: { version: '2.0', generator: 'Fresnel Vehicles', extras: { fresnelVehicle } },
      extensionsUsed: ['MSFT_lod'],
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes,
      meshes,
      materials: [{ doubleSided: true, pbrMetallicRoughness: { metallicFactor: 0.22, roughnessFactor: 0.38 } }],
      accessors,
      bufferViews,
      buffers: [{ byteLength: size }],
    },
    parts,
    bufferViews,
    size,
  );
}
