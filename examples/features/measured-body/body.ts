/**
 * A body as numbers: reads the file `scripts/mhr/convert.py` makes of Meta's Momentum Human Rig, and works out its
 * skeleton and surface for a build and a pose. Nothing here knows of three.js or DMS.
 *
 * The rig is in centimeters, Y up, the face toward +Z, the person's left toward +X. A joint's state is eight numbers:
 * place, turn (x y z w) and size.
 */

type Numbers = Float32Array | Int8Array | Uint8Array | Int16Array | Uint16Array;
interface Entry { type: 'i8' | 'u8' | 'i16' | 'u16' | 'f32'; at: number; shape: number[]; scale?: number[] }
interface Header { format: string; version: number; source: string; joints: string[]; parameters: string[]; arrays: Record<string, Entry>; correctionPoints?: number[]; correctionScales?: number[] }

const KINDS = { i8: Int8Array, u8: Uint8Array, i16: Int16Array, u16: Uint16Array, f32: Float32Array };

/** The corrections of one joint: how far its units fire, and what they add to the resting surface. */
export interface Correction {
  joint: number;
  /** Which of the 750 numbers of the pose it looks at: (joint - 2) * 6 + one of two columns of its turn. */
  inputs: Uint16Array;
  /** 24 rows of `inputs.length`. */
  units: Float32Array;
  modes: number;
  /** `modes` rows of 24. */
  amounts: Float32Array;
  points: Uint16Array;
  /** `modes` × `points` × 3, centimeters. */
  shapes: Float32Array;
  /** Taken off each amount: what is in `common` already. */
  less: Float32Array;
}

export class BodyModel {
  readonly source: string;
  readonly joints: readonly string[];
  readonly parameters: readonly string[];
  readonly parents: Int16Array;
  readonly offsets: Float32Array;
  readonly prerotations: Float32Array;
  readonly inverseBind: Float32Array;
  readonly points: number;
  readonly faces: Uint16Array;
  readonly surface: Float32Array;
  /** 45 of them, each `points * 3`: 20 for the build, 20 for the head, 5 for the hands. */
  readonly shapes: Float32Array;
  readonly skinJoint: Uint8Array;
  readonly skinWeight: Float32Array;
  readonly corrections: readonly Correction[];
  /** The part of the corrections that all poses have in common. */
  readonly common: Float32Array | null;
  /** Least and most of each parameter that has a limit. */
  readonly limits: ReadonlyMap<string, readonly [number, number]>;
  private readonly row: Uint16Array;
  private readonly column: Uint8Array;
  private readonly value: Float32Array;

  constructor(file: ArrayBuffer) {
    const view = new DataView(file);
    if (file.byteLength < 8 || view.getUint32(0, false) !== 0x46424459) throw new Error('Not a body file. scripts/mhr/convert.py makes one.');
    const size = view.getUint32(4, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 8, size))) as Header;
    if (head.format !== 'fresnel-body' || head.version !== 1) throw new Error(`This body file is version ${head.version}; the reader knows version 1. Make it again with scripts/mhr/convert.py.`);
    const start = 8 + size;
    const raw = <T extends Numbers>(name: string): T => {
      const e = head.arrays[name];
      if (!e) throw new Error(`The body file has no "${name}".`);
      return new KINDS[e.type](file, start + e.at, e.shape.reduce((a, b) => a * b, 1)) as T;
    };
    const floats = (name: string): Float32Array => {
      const a = raw(name), s = head.arrays[name].scale;
      if (!s) return a as Float32Array;
      const each = a.length / s.length;
      return Float32Array.from(a, (x, i) => x * s[Math.floor(i / each)]);
    };
    this.source = head.source;
    this.joints = head.joints;
    this.parameters = head.parameters;
    this.parents = raw('parents');
    this.offsets = raw('offsets');
    this.prerotations = raw('prerotations');
    this.inverseBind = raw('inverseBind');
    this.row = raw('transformRow');
    this.column = raw('transformColumn');
    this.value = raw('transformValue');
    this.faces = raw('faces');
    this.surface = floats('surface');
    this.points = this.surface.length / 3;
    this.shapes = floats('shapes');
    this.skinJoint = raw('skinJoint');
    this.skinWeight = floats('skinWeight');
    const which = raw('limitParameter'), least = raw('limitMin'), most = raw('limitMax'), limits = new Map<string, readonly [number, number]>();
    which.forEach((p, i) => { if (p < head.parameters.length) limits.set(head.parameters[p], [least[i], most[i]]); });
    this.limits = limits;

    this.common = head.arrays.correctionCommon ? floats('correctionCommon') : null;
    const corrections: Correction[] = [];
    if (head.arrays.correctionJoint) {
      const inputsAt = raw('correctionInputsAt'), inputs = raw<Uint16Array>('correctionInputs'), units = raw<Float32Array>('correctionUnits'), amounts = raw<Float32Array>('correctionAmounts');
      const modesAt = raw('correctionModesAt'), points = raw<Uint16Array>('correctionPoints'), shapes = raw('correctionShapes'), less = head.arrays.correctionLess ? raw<Float32Array>('correctionLess') : new Float32Array(modesAt[modesAt.length - 1]);
      let p = 0, u = 0, s = 0;
      raw('correctionJoint').forEach((joint, i) => {
        const wide = inputsAt[i + 1] - inputsAt[i], modes = modesAt[i + 1] - modesAt[i], many = head.correctionPoints![i], own = new Float32Array(modes * many * 3);
        for (let m = 0; m < modes; m++) {
          const scale = head.correctionScales?.[modesAt[i] + m] ?? 1;
          for (let k = 0; k < many * 3; k++) own[m * many * 3 + k] = shapes[s++] * scale;
        }
        corrections.push({ joint, inputs: inputs.subarray(inputsAt[i], inputsAt[i + 1]), units: units.subarray(u, u + wide * 24), modes, amounts: amounts.subarray(modesAt[i] * 24, modesAt[i + 1] * 24), points: points.subarray(p, p + many), shapes: own, less: less.subarray(modesAt[i], modesAt[i + 1]) });
        p += many;
        u += wide * 24;
      });
    }
    this.corrections = corrections;
  }

  joint(name: string): number {
    const i = this.joints.indexOf(name);
    if (i < 0) throw new Error(`The body has no joint "${name}".`);
    return i;
  }

  /** The rig's 204 parameters to seven numbers a joint: place, three angles, size as a power of two. */
  jointNumbers(parameters: ArrayLike<number>, out = new Float64Array(this.joints.length * 7)): Float64Array {
    out.fill(0);
    for (let i = 0; i < this.value.length; i++) out[this.row[i]] += this.value[i] * parameters[this.column[i]];
    return out;
  }

  /** Each joint's place, turn and size in the world. `turns`, if given, takes each joint's own turn without its resting one. */
  skeleton(numbers: ArrayLike<number>, turns?: Float64Array, out = new Float64Array(this.joints.length * 8)): Float64Array {
    const pre = this.prerotations, off = this.offsets, q = [0, 0, 0, 0], v = [0, 0, 0];
    for (let j = 0; j < this.joints.length; j++) {
      const a = j * 7, o = j * 8, p = this.parents[j] * 8;
      const cr = Math.cos(numbers[a + 3] / 2), sr = Math.sin(numbers[a + 3] / 2), cp = Math.cos(numbers[a + 4] / 2), sp = Math.sin(numbers[a + 4] / 2), cy = Math.cos(numbers[a + 5] / 2), sy = Math.sin(numbers[a + 5] / 2);
      q[0] = sr * cp * cy - cr * sp * sy;
      q[1] = cr * sp * cy + sr * cp * sy;
      q[2] = cr * cp * sy - sr * sp * cy;
      q[3] = cr * cp * cy + sr * sp * sy;
      if (turns) for (let k = 0; k < 4; k++) turns[j * 4 + k] = q[k];
      multiply(pre, j * 4, q, 0, q, 0);
      for (let k = 0; k < 3; k++) v[k] = numbers[a + k] + off[j * 3 + k];
      const size = 2 ** numbers[a + 6];
      if (p < 0) { out[o] = v[0]; out[o + 1] = v[1]; out[o + 2] = v[2]; for (let k = 0; k < 4; k++) out[o + 3 + k] = q[k]; out[o + 7] = size; continue; }
      carry(out, p, v[0], v[1], v[2], out, o);
      multiply(out, p + 3, q, 0, out, o + 3);
      out[o + 7] = out[p + 7] * size;
    }
    return out;
  }

  /** The resting surface of a build: 45 numbers, 0 the average, 1 one standard deviation. */
  build(shape: ArrayLike<number>, out = new Float32Array(this.points * 3)): Float32Array {
    const n = this.points * 3;
    out.set(this.surface);
    for (let s = 0; s < shape.length; s++) {
      const by = shape[s];
      if (by) for (let k = 0, a = s * n; k < n; k++, a++) out[k] += by * this.shapes[a];
    }
    return out;
  }

  /** How far each correction applies for these turns (4 numbers a joint), one after the other. */
  correctionAmounts(turns: ArrayLike<number>, out: Float32Array | Float64Array): void {
    let at = 0;
    for (const c of this.corrections) {
      const wide = c.inputs.length;
      for (let i = 0; i < wide; i++) pose[i] = feature(turns, c.inputs[i]);
      for (let m = 0; m < c.modes; m++) out[at + m] = -c.less[m];
      for (let u = 0; u < 24; u++) {
        let fires = 0;
        for (let i = 0, a = u * wide; i < wide; i++, a++) fires += c.units[a] * pose[i];
        if (fires > 0) for (let m = 0; m < c.modes; m++) out[at + m] += fires * c.amounts[m * 24 + u];
      }
      at += c.modes;
    }
  }

  get correctionCount(): number {
    return this.corrections.reduce((n, c) => n + c.modes, 0);
  }

  /** Adds the corrections to a resting surface. */
  correct(amounts: ArrayLike<number>, surface: Float32Array | Float64Array): void {
    if (this.common) for (let k = 0; k < surface.length; k++) surface[k] += this.common[k];
    let at = 0;
    for (const c of this.corrections) {
      const n = c.points.length;
      for (let m = 0; m < c.modes; m++) {
        const by = amounts[at++];
        if (by) for (let k = 0, a = m * n * 3; k < n; k++, a += 3) { const p = c.points[k] * 3; surface[p] += by * c.shapes[a]; surface[p + 1] += by * c.shapes[a + 1]; surface[p + 2] += by * c.shapes[a + 2]; }
      }
    }
  }

  /** A resting surface moved with its skeleton. */
  skin(states: ArrayLike<number>, surface: ArrayLike<number>, out: Float32Array | Float64Array = new Float64Array(this.points * 3)): Float32Array | Float64Array {
    out.fill(0);
    const bound = new Float64Array(this.joints.length * 8), v = [0, 0, 0];
    for (let j = 0; j < this.joints.length; j++) {
      const o = j * 8, b = this.inverseBind;
      carry(states, o, b[o], b[o + 1], b[o + 2], bound, o);
      multiply(states, o + 3, b, o + 3, bound, o + 3);
      bound[o + 7] = states[o + 7] * b[o + 7];
    }
    for (let p = 0; p < this.points; p++) {
      for (let k = p * 4; k < p * 4 + 4; k++) {
        const w = this.skinWeight[k];
        if (!w) continue;
        carry(bound, this.skinJoint[k] * 8, surface[p * 3], surface[p * 3 + 1], surface[p * 3 + 2], v, 0);
        for (let r = 0; r < 3; r++) out[p * 3 + r] += w * v[r];
      }
    }
    return out;
  }
}

const pose = new Float64Array(64);

/** One of the numbers the corrections look at: the first two columns of a joint's turn, 0 when it doesn't turn. */
export function feature(turns: ArrayLike<number>, input: number): number {
  const o = (Math.floor(input / 6) + 2) * 4, x = turns[o], y = turns[o + 1], z = turns[o + 2], w = turns[o + 3];
  switch (input % 6) {
    case 0: return -2 * (y * y + z * z);
    case 1: return 2 * (x * y + w * z);
    case 2: return 2 * (x * z - w * y);
    case 3: return 2 * (x * y - w * z);
    case 4: return -2 * (x * x + z * z);
    default: return 2 * (y * z + w * x);
  }
}

/** a · b, both x y z w; may write over either. */
export function multiply(a: ArrayLike<number>, i: number, b: ArrayLike<number>, j: number, out: { [n: number]: number }, o: number): void {
  const ax = a[i], ay = a[i + 1], az = a[i + 2], aw = a[i + 3], bx = b[j], by = b[j + 1], bz = b[j + 2], bw = b[j + 3];
  const x = aw * bx + ax * bw + ay * bz - az * by, y = aw * by - ax * bz + ay * bw + az * bx, z = aw * bz + ax * by - ay * bx + az * bw, w = aw * bw - ax * bx - ay * by - az * bz;
  const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
  out[o] = x * l;
  out[o + 1] = y * l;
  out[o + 2] = z * l;
  out[o + 3] = w * l;
}

/** A point carried by the state at `states[s]`: place + turn · (size · point). */
export function carry(states: ArrayLike<number>, s: number, px: number, py: number, pz: number, out: { [n: number]: number }, o: number): void {
  const k = states[s + 7], x = px * k, y = py * k, z = pz * k, qx = states[s + 3], qy = states[s + 4], qz = states[s + 5], qw = states[s + 6];
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  out[o] = states[s] + x + qw * tx + qy * tz - qz * ty;
  out[o + 1] = states[s + 1] + y + qw * ty + qz * tx - qx * tz;
  out[o + 2] = states[s + 2] + z + qw * tz + qx * ty - qy * tx;
}
