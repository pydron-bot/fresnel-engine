/** Packs a world's numbers into bytes and back, bit for bit. */
import type { PhysicsSnapshot } from './types';

type Numbers = Float64Array | Int32Array | Uint8Array;
const TYPES = [Float64Array, Int32Array, Uint8Array] as const;

export class StateWriter {
  private readonly parts: { type: number; bytes: Uint8Array; count: number }[] = [];

  /** The first `count` numbers of an array. */
  put(a: Numbers, count = a.length): this {
    const type = TYPES.findIndex((t) => a instanceof t);
    this.parts.push({ type, count, bytes: new Uint8Array(a.buffer, a.byteOffset, count * a.BYTES_PER_ELEMENT).slice() });
    return this;
  }

  list(a: readonly number[]): this {
    return this.put(Float64Array.from(a));
  }

  finish(): Uint8Array {
    const size = this.parts.reduce((s, p) => s + 8 + Math.ceil(p.bytes.length / 8) * 8, 0);
    const out = new Uint8Array(size), head = new DataView(out.buffer);
    let at = 0;
    for (const p of this.parts) {
      head.setUint32(at, p.type, true);
      head.setUint32(at + 4, p.count, true);
      out.set(p.bytes, at + 8);
      at += 8 + Math.ceil(p.bytes.length / 8) * 8;
    }
    return out;
  }
}

export class StateReader {
  private at = 0;
  private readonly bytes: Uint8Array<ArrayBuffer>;

  constructor(bytes: Uint8Array) {
    this.bytes = new Uint8Array(bytes); // On an 8-byte boundary, and nobody else's.
    // All of it is there, before anything is changed by it.
    for (const head = new DataView(this.bytes.buffer); this.at < this.bytes.length; this.next(head.getUint32(this.at, true)));
    this.at = 0;
  }

  private next(type: number): Numbers {
    if (this.at + 8 > this.bytes.length) throw new RangeError('This physics snapshot is cut short');
    const head = new DataView(this.bytes.buffer, this.at, 8), count = head.getUint32(4, true);
    if (head.getUint32(0, true) !== type || type >= TYPES.length) throw new RangeError('This physics snapshot is damaged');
    const Type = TYPES[type], size = count * Type.BYTES_PER_ELEMENT;
    if (this.at + 8 + size > this.bytes.length) throw new RangeError('This physics snapshot is cut short');
    const out = new Type(this.bytes.buffer, this.at + 8, count);
    this.at += 8 + Math.ceil(size / 8) * 8;
    return out;
  }

  floats(): Float64Array {
    return this.next(0) as Float64Array;
  }

  ints(): Int32Array {
    return this.next(1) as Int32Array;
  }

  bytesOf(): Uint8Array {
    return this.next(2) as Uint8Array;
  }

  list(): number[] {
    return Array.from(this.floats());
  }
}

const NAMES = { f64: Float64Array, i32: Int32Array, u8: Uint8Array } as const;

/** A snapshot as text, for a save file or localStorage. */
export function encodePhysicsSnapshot(snapshot: PhysicsSnapshot): string {
  return JSON.stringify(snapshot, (_key, v: unknown) => {
    for (const [name, Type] of Object.entries(NAMES)) {
      if (!(v instanceof Type)) continue;
      const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
      let text = '';
      for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return { $: name, data: btoa(text) };
    }
    return v;
  });
}

export function decodePhysicsSnapshot(text: string): PhysicsSnapshot {
  const s = JSON.parse(text, (_key, v: unknown) => {
    const packed = v as { $?: keyof typeof NAMES; data?: string } | null;
    if (!packed || typeof packed !== 'object' || typeof packed.data !== 'string' || !packed.$ || !(packed.$ in NAMES)) return v;
    const raw = atob(packed.data), bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
    return new NAMES[packed.$](bytes.buffer);
  }) as PhysicsSnapshot;
  if (s?.format !== 1 || !(s.state instanceof Uint8Array)) throw new RangeError('Not a physics snapshot this version can read');
  return s;
}
