/**
 * Reads the files that phones and training programs write captured places to, and writes them again: `.ply` in the layout of
 * the first 3D Gaussian splatting program, a plain `.ply` of coloured points, `.splat` and `.spz`.
 */
import { emptyCloud, SH0, shCoefficients, type SplatCloud, type SplatDegree, pickSplats } from './cloud';

export type SplatFormat = 'ply' | 'points' | 'splat' | 'spz';
export interface SplatFile {
  cloud: SplatCloud;
  format: SplatFormat;
  /** The file broke off early; what was in it is there. */
  cut?: boolean;
}
/** Told how much of the file has been read, 0 to 1. */
export type SplatProgress = (done: number) => void;

const byte = (v: number): number => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));
const signed = (v: number): number => Math.max(-128, Math.min(127, Math.round(v * 128)));
const sigmoid = (v: number): number => 1 / (1 + Math.exp(-v));

/** Any of them, told apart by what is in the file; `name` only helps with `.splat`, which has no mark of its own. */
export async function readSplats(data: ArrayBuffer, name = '', progress?: SplatProgress): Promise<SplatFile> {
  const file = await readAny(data, name, progress), sound = soundSplats(file.cloud);
  return sound ? { ...file, cloud: pickSplats(file.cloud, sound) } : file;
}
/** Which splats have a place and a size that are numbers; null if all do, as in nearly every file. */
function soundSplats({ count, position, scale }: SplatCloud): number[] | null {
  const ok = (i: number): boolean => {
    let sum = 0;
    for (let a = i * 3; a < i * 3 + 3; a++) sum += position[a] * 0 + scale[a] * 0;
    return sum === 0;
  };
  let bad = 0;
  for (let i = 0; i < count; i++) if (!ok(i)) bad++;
  if (!bad) return null;
  const keep: number[] = [];
  for (let i = 0; i < count; i++) if (ok(i)) keep.push(i);
  return keep;
}
async function readAny(data: ArrayBuffer, name: string, progress?: SplatProgress): Promise<SplatFile> {
  const b = new Uint8Array(data, 0, Math.min(4, data.byteLength));
  if (b[0] === 0x70 && b[1] === 0x6c && b[2] === 0x79) return readPly(data, progress);
  if (b[0] === 0x1f && b[1] === 0x8b) return { cloud: readSpz(await gunzip(data), progress), format: 'spz' };
  if (b[0] === 0x4e && b[1] === 0x47 && b[2] === 0x53 && b[3] === 0x50) return { cloud: readSpz(data, progress), format: 'spz' };
  if (data.byteLength > 0 && data.byteLength % 32 === 0 && !/\.(?!splat$)\w+$/i.test(name)) return { cloud: readSplat(data, progress), format: 'splat' };
  throw new Error('This is not a scan the page can read. It takes .ply, .splat and .spz files.');
}

async function gunzip(data: ArrayBuffer): Promise<ArrayBuffer> {
  return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
async function gzip(data: ArrayBuffer): Promise<ArrayBuffer> {
  return new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
}

// ---- .ply

const SIZES: Record<string, number> = { char: 1, int8: 1, uchar: 1, uint8: 1, short: 2, int16: 2, ushort: 2, uint16: 2, int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };
type Read = (at: number) => number;
interface PlyHeader {
  count: number;
  /** Bytes of one point; what stands where in it. */
  stride: number;
  fields: Map<string, { type: string; at: number }>;
  start: number;
  ascii: boolean;
}

function plyHeader(bytes: Uint8Array): PlyHeader {
  let end = 0, text = '';
  // The header is text and ends with a line of its own.
  for (const most = Math.min(bytes.length, 65536); end < most; ) {
    let line = '';
    while (end < most && bytes[end] !== 10) line += String.fromCharCode(bytes[end++]);
    end++;
    text += line.trimEnd() + '\n';
    if (line.trim() === 'end_header') break;
  }
  if (!text.endsWith('end_header\n')) throw new Error('This .ply file has no complete header.');
  const lines = text.split('\n'), fields: PlyHeader['fields'] = new Map();
  const format = lines.find((l) => l.startsWith('format '))?.split(/\s+/)[1];
  if (format !== 'binary_little_endian' && format !== 'ascii') throw new Error(`This .ply file is written as ${format ?? 'something unknown'}; the page reads binary little endian and ascii.`);
  let element = '', count = -1, stride = 0, before = 0, others = 0;
  for (const line of lines) {
    const w = line.trim().split(/\s+/);
    if (w[0] === 'element') {
      element = w[1];
      if (element === 'vertex') count = Number(w[2]);
      else if (element === 'chunk') throw new Error('This is a packed .ply. Export the scan as a plain .ply, .splat or .spz.');
      else others = Number(w[2]);
    } else if (w[0] === 'property') {
      if (element === 'vertex') {
        const size = SIZES[w[1]];
        if (!size) throw new Error(`This .ply file has a property the page can't read: ${w.slice(1).join(' ')}.`);
        fields.set(w[2], { type: w[1], at: stride });
        stride += size;
      } else if (count < 0) {
        if (!SIZES[w[1]]) throw new Error('This .ply file has lists before its points.');
        before += SIZES[w[1]] * others;
      }
    }
  }
  if (!(count >= 0) || !fields.has('x') || !fields.has('y') || !fields.has('z')) throw new Error('This .ply file has no points.');
  return { count, stride, fields, start: end + before, ascii: format === 'ascii' };
}

function reader(view: DataView, type: string): Read {
  switch (type) {
    case 'char': case 'int8': return (at) => view.getInt8(at);
    case 'uchar': case 'uint8': return (at) => view.getUint8(at);
    case 'short': case 'int16': return (at) => view.getInt16(at, true);
    case 'ushort': case 'uint16': return (at) => view.getUint16(at, true);
    case 'int': case 'int32': return (at) => view.getInt32(at, true);
    case 'uint': case 'uint32': return (at) => view.getUint32(at, true);
    case 'double': case 'float64': return (at) => view.getFloat64(at, true);
    default: return (at) => view.getFloat32(at, true);
  }
}

export function readPly(data: ArrayBuffer, progress?: SplatProgress): SplatFile {
  const head = plyHeader(new Uint8Array(data)), { fields, stride } = head;
  let { count } = head, value: (i: number, name: string) => number;
  if (head.ascii) {
    const words = new TextDecoder().decode(new Uint8Array(data, head.start)).trim().split(/\s+/), names = [...fields.keys()];
    count = Math.min(count, Math.floor(words.length / names.length));
    const at = new Map(names.map((n, i) => [n, i]));
    value = (i, name) => Number(words[i * names.length + at.get(name)!]);
  } else {
    const view = new DataView(data, head.start), reads = new Map([...fields].map(([n, f]) => [n, { read: reader(view, f.type), at: f.at }]));
    // A download that broke off still shows what there is of it.
    count = Math.min(count, Math.floor(view.byteLength / stride));
    value = (i, name) => {
      const f = reads.get(name)!;
      return f.read(i * stride + f.at);
    };
  }
  const has = (...names: string[]): boolean => names.every((n) => fields.has(n));
  const tick = (i: number): void => {
    if (progress && i % 65536 === 0) progress(i / count);
  };
  if (!has('scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3', 'opacity')) return { cloud: points(count, value, fields, tick), format: 'points', cut: count < head.count };

  let rest = 0;
  while (fields.has(`f_rest_${rest}`)) rest++;
  const degree = (rest >= 45 ? 3 : rest >= 24 ? 2 : rest >= 9 ? 1 : 0) as SplatDegree, k = shCoefficients(degree), each = rest / 3;
  const cut = count < head.count;
  const cloud = emptyCloud(count, degree), dc = has('f_dc_0', 'f_dc_1', 'f_dc_2'), names = Array.from({ length: k * 3 }, (_, i) => `f_rest_${Math.floor(i / 3) + (i % 3) * each}`);
  const color = colors(fields);
  for (let i = 0; i < count; i++) {
    tick(i);
    cloud.position[i * 3] = value(i, 'x');
    cloud.position[i * 3 + 1] = value(i, 'y');
    cloud.position[i * 3 + 2] = value(i, 'z');
    for (let a = 0; a < 3; a++) {
      cloud.scale[i * 3 + a] = Math.exp(value(i, `scale_${a}`));
      cloud.color[i * 4 + a] = dc ? byte((0.5 + SH0 * value(i, `f_dc_${a}`)) * 255) : color ? byte(value(i, color.names[a]) * color.gain) : 255;
    }
    cloud.color[i * 4 + 3] = byte(sigmoid(value(i, 'opacity')) * 255);
    turn(cloud.rotation, i, value(i, 'rot_1'), value(i, 'rot_2'), value(i, 'rot_3'), value(i, 'rot_0'));
    // The file has all of red first, then green, then blue.
    for (let a = 0; a < k * 3; a++) cloud.sh[i * k * 3 + a] = signed(value(i, names[a]));
  }
  return { cloud, format: 'ply', cut };
}

function colors(fields: PlyHeader['fields']): { names: string[]; gain: number } | null {
  for (const names of [['red', 'green', 'blue'], ['r', 'g', 'b'], ['diffuse_red', 'diffuse_green', 'diffuse_blue']]) {
    const type = fields.get(names[0])?.type;
    if (type && fields.has(names[1]) && fields.has(names[2])) return { names, gain: /float|double/.test(type) ? 255 : /16|short/.test(type) ? 1 / 257 : 1 };
  }
  return null;
}

/** Points without a size: each becomes a round spot as wide as it is far to its neighbours. */
function points(count: number, value: (i: number, name: string) => number, fields: PlyHeader['fields'], tick: (i: number) => void): SplatCloud {
  const cloud = emptyCloud(count), color = colors(fields);
  for (let i = 0; i < count; i++) {
    tick(i);
    cloud.position[i * 3] = value(i, 'x');
    cloud.position[i * 3 + 1] = value(i, 'y');
    cloud.position[i * 3 + 2] = value(i, 'z');
    for (let a = 0; a < 3; a++) cloud.color[i * 4 + a] = color ? byte(value(i, color.names[a]) * color.gain) : 200;
    cloud.color[i * 4 + 3] = 242;
  }
  cloud.scale.set(pointSizes(cloud.position, count));
  return cloud;
}

/** How wide to draw points so that a surface closes: from how many share a cell of a grid, in finer and finer grids. */
function pointSizes(p: Float32Array, count: number): Float32Array {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], out = new Float32Array(count * 3);
  for (let i = 0; i < count * 3; i++) if (Number.isFinite(p[i])) {
    lo[i % 3] = Math.min(lo[i % 3], p[i]);
    hi[i % 3] = Math.max(hi[i % 3], p[i]);
  }
  const wide = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1, size = new Float32Array(count).fill(wide / Math.sqrt(count || 1));
  for (let cells = 32; cells <= 1024; cells *= 2) {
    const h = wide / cells, held = new Map<number, number>(), key = (i: number): number => (Math.floor((p[i * 3] - lo[0]) / h) * 1025 + Math.floor((p[i * 3 + 1] - lo[1]) / h)) * 1025 + Math.floor((p[i * 3 + 2] - lo[2]) / h);
    for (let i = 0; i < count; i++) held.set(key(i), (held.get(key(i)) ?? 0) + 1);
    // Points lie on surfaces: n of them share an area of about a cell's side squared.
    for (let i = 0; i < count; i++) {
      const n = held.get(key(i))!;
      if (n >= 4) size[i] = h / Math.sqrt(n);
    }
  }
  for (let i = 0; i < count; i++) out.fill(size[i] * 0.6, i * 3, i * 3 + 3);
  return out;
}

function turn(rotation: Float32Array, i: number, x: number, y: number, z: number, w: number): void {
  const n = Math.hypot(x, y, z, w);
  if (!(n > 1e-12) || !Number.isFinite(n)) return;
  rotation[i * 4] = x / n;
  rotation[i * 4 + 1] = y / n;
  rotation[i * 4 + 2] = z / n;
  rotation[i * 4 + 3] = w / n;
}

/** The common layout: position, normal, `f_dc`, `f_rest`, opacity before the sigmoid, logarithm of the scale, w x y z. */
export function writePly(cloud: SplatCloud): ArrayBuffer {
  const k = shCoefficients(cloud.degree), names = ['x', 'y', 'z', 'nx', 'ny', 'nz', 'f_dc_0', 'f_dc_1', 'f_dc_2', ...Array.from({ length: k * 3 }, (_, i) => `f_rest_${i}`), 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'];
  const head = new TextEncoder().encode(`ply\nformat binary_little_endian 1.0\nelement vertex ${cloud.count}\n${names.map((n) => `property float ${n}\n`).join('')}end_header\n`);
  const out = new ArrayBuffer(head.length + cloud.count * names.length * 4), view = new DataView(out);
  new Uint8Array(out).set(head);
  let at = head.length;
  const put = (v: number): void => {
    view.setFloat32(at, v, true);
    at += 4;
  };
  for (let i = 0; i < cloud.count; i++) {
    for (let a = 0; a < 3; a++) put(cloud.position[i * 3 + a]);
    for (let a = 0; a < 3; a++) put(0);
    for (let a = 0; a < 3; a++) put((cloud.color[i * 4 + a] / 255 - 0.5) / SH0);
    for (let c = 0; c < 3; c++) for (let j = 0; j < k; j++) put(cloud.sh[(i * k + j) * 3 + c] / 128);
    const o = Math.min(0.9999, Math.max(0.0001, cloud.color[i * 4 + 3] / 255));
    put(Math.log(o / (1 - o)));
    for (let a = 0; a < 3; a++) put(Math.log(Math.max(1e-12, cloud.scale[i * 3 + a])));
    put(cloud.rotation[i * 4 + 3]);
    for (let a = 0; a < 3; a++) put(cloud.rotation[i * 4 + a]);
  }
  return out;
}

/** Only positions and colours, as a laser scanner writes them. */
export function writePoints(cloud: SplatCloud, ascii = false): ArrayBuffer {
  const head = `ply\nformat ${ascii ? 'ascii' : 'binary_little_endian'} 1.0\ncomment points only\nelement vertex ${cloud.count}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nelement face 0\nproperty list uchar int vertex_indices\nend_header\n`;
  if (ascii) {
    const lines = Array.from({ length: cloud.count }, (_, i) => [...cloud.position.subarray(i * 3, i * 3 + 3), ...cloud.color.subarray(i * 4, i * 4 + 3)].join(' '));
    return new TextEncoder().encode(head + lines.join('\n') + '\n').buffer as ArrayBuffer;
  }
  const h = new TextEncoder().encode(head), out = new ArrayBuffer(h.length + cloud.count * 15), view = new DataView(out);
  new Uint8Array(out).set(h);
  for (let i = 0; i < cloud.count; i++) for (let a = 0; a < 3; a++) {
    view.setFloat32(h.length + i * 15 + a * 4, cloud.position[i * 3 + a], true);
    view.setUint8(h.length + i * 15 + 12 + a, cloud.color[i * 4 + a]);
  }
  return out;
}

// ---- .splat: 32 bytes each: position and scale as floats, colour, and the quaternion w x y z as bytes round 128.

export function readSplat(data: ArrayBuffer, progress?: SplatProgress): SplatCloud {
  const count = Math.floor(data.byteLength / 32), cloud = emptyCloud(count), view = new DataView(data);
  for (let i = 0; i < count; i++) {
    if (progress && i % 65536 === 0) progress(i / count);
    const at = i * 32;
    for (let a = 0; a < 3; a++) {
      cloud.position[i * 3 + a] = view.getFloat32(at + a * 4, true);
      cloud.scale[i * 3 + a] = view.getFloat32(at + 12 + a * 4, true);
    }
    for (let a = 0; a < 4; a++) cloud.color[i * 4 + a] = view.getUint8(at + 24 + a);
    const q = (a: number): number => view.getUint8(at + 28 + a) - 128;
    turn(cloud.rotation, i, q(1), q(2), q(3), q(0));
  }
  return cloud;
}
export function writeSplat(cloud: SplatCloud): ArrayBuffer {
  const out = new ArrayBuffer(cloud.count * 32), view = new DataView(out);
  for (let i = 0; i < cloud.count; i++) {
    const at = i * 32;
    for (let a = 0; a < 3; a++) {
      view.setFloat32(at + a * 4, cloud.position[i * 3 + a], true);
      view.setFloat32(at + 12 + a * 4, cloud.scale[i * 3 + a], true);
    }
    for (let a = 0; a < 4; a++) {
      view.setUint8(at + 24 + a, cloud.color[i * 4 + a]);
      view.setUint8(at + 28 + a, byte(cloud.rotation[i * 4 + ((a + 3) % 4)] * 128 + 128));
    }
  }
  return out;
}

// ---- .spz, unpacked: a header of 16 bytes, then all positions, all opacities, all colours and so on.

const SPZ = 0x5053474e, SPZ_COLOR = 0.15;
export function readSpz(data: ArrayBuffer, progress?: SplatProgress): SplatCloud {
  const view = new DataView(data), b = new Uint8Array(data);
  if (data.byteLength < 16 || view.getUint32(0, true) !== SPZ) throw new Error('This packed file is not an .spz scan.');
  const version = view.getUint32(4, true), count = view.getUint32(8, true), files = b[12], fine = 1 / (1 << b[13]);
  if (version !== 2 && version !== 3) throw new Error(`This .spz file is of version ${version}; the page reads versions 2 and 3.`);
  if (files > 3) throw new Error('This .spz file is damaged.');
  const k = shCoefficients(files as SplatDegree) * 3, turned = version === 3 ? 4 : 3, need = 16 + count * (9 + 1 + 3 + 3 + turned + k);
  if (data.byteLength < need) throw new Error('This .spz file ends too early.');
  const cloud = emptyCloud(count, files as SplatDegree);
  const alpha = 16 + count * 9, color = alpha + count, scale = color + count * 3, rotation = scale + count * 3, sh = rotation + count * turned, q = [0, 0, 0, 0];
  for (let i = 0; i < count; i++) {
    if (progress && i % 65536 === 0) progress(i / count);
    for (let a = 0; a < 3; a++) {
      const at = 16 + i * 9 + a * 3;
      cloud.position[i * 3 + a] = (((b[at] | (b[at + 1] << 8) | (b[at + 2] << 16)) << 8) >> 8) * fine;
      cloud.color[i * 4 + a] = byte((0.5 + (SH0 * (b[color + i * 3 + a] / 255 - 0.5)) / SPZ_COLOR) * 255);
      cloud.scale[i * 3 + a] = Math.exp(b[scale + i * 3 + a] / 16 - 10);
    }
    cloud.color[i * 4 + 3] = b[alpha + i];
    const at = rotation + i * turned;
    if (version === 3) {
      // The largest of the four is left out; the others have 9 bits and a sign.
      let bits = view.getUint32(at, true), sum = 0;
      const largest = bits >>> 30;
      for (let a = 3; a >= 0; a--) {
        if (a === largest) continue;
        const v = ((bits & 511) / 511) * Math.SQRT1_2;
        q[a] = bits & 512 ? -v : v;
        sum += v * v;
        bits >>>= 10;
      }
      q[largest] = Math.sqrt(Math.max(0, 1 - sum));
    } else {
      for (let a = 0; a < 3; a++) q[a] = b[at + a] / 127.5 - 1;
      q[3] = Math.sqrt(Math.max(0, 1 - q[0] * q[0] - q[1] * q[1] - q[2] * q[2]));
    }
    turn(cloud.rotation, i, q[0], q[1], q[2], q[3]);
  }
  for (let i = 0; i < count * k; i++) cloud.sh[i] = b[sh + i] - 128;
  return cloud;
}

export interface SpzOptions {
  version?: 2 | 3;
  /** Bits after the point of a position: 12 is a quarter of a millimetre. */
  fractionalBits?: number;
  /** Bits kept of each harmonic: fewer pack smaller. */
  shBits?: number;
}
/** Not yet packed with gzip; `packSpz` does both. */
export function writeSpz(cloud: SplatCloud, { version = 3, fractionalBits = 12, shBits = 5 }: SpzOptions = {}): ArrayBuffer {
  const n = cloud.count, k = shCoefficients(cloud.degree) * 3, turned = version === 3 ? 4 : 3, out = new ArrayBuffer(16 + n * (16 + turned + k)), view = new DataView(out), b = new Uint8Array(out);
  view.setUint32(0, SPZ, true);
  view.setUint32(4, version, true);
  view.setUint32(8, n, true);
  b[12] = cloud.degree;
  b[13] = fractionalBits;
  const alpha = 16 + n * 9, color = alpha + n, scale = color + n * 3, rotation = scale + n * 3, sh = rotation + n * turned, coarse = 1 << (8 - shBits);
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) {
      const v = Math.max(-8388608, Math.min(8388607, Math.round(cloud.position[i * 3 + a] * (1 << fractionalBits)))), at = 16 + i * 9 + a * 3;
      b[at] = v & 255;
      b[at + 1] = (v >> 8) & 255;
      b[at + 2] = (v >> 16) & 255;
      b[color + i * 3 + a] = byte((((cloud.color[i * 4 + a] / 255 - 0.5) / SH0) * SPZ_COLOR + 0.5) * 255);
      b[scale + i * 3 + a] = byte((Math.log(Math.max(1e-12, cloud.scale[i * 3 + a])) + 10) * 16);
    }
    b[alpha + i] = cloud.color[i * 4 + 3];
    const q = cloud.rotation.subarray(i * 4, i * 4 + 4), at = rotation + i * turned;
    if (version === 3) {
      let largest = 0;
      for (let a = 1; a < 4; a++) if (Math.abs(q[a]) > Math.abs(q[largest])) largest = a;
      let bits = largest;
      for (let a = 0; a < 4; a++) {
        if (a === largest) continue;
        const minus = q[a] < 0 !== q[largest] < 0 ? 1 : 0;
        bits = ((bits << 10) | (minus << 9) | Math.min(511, Math.round((511 * Math.abs(q[a])) / Math.SQRT1_2))) >>> 0;
      }
      view.setUint32(at, bits, true);
    } else for (let a = 0; a < 3; a++) b[at + a] = byte((q[a] * (q[3] < 0 ? -1 : 1) + 1) * 127.5);
  }
  for (let i = 0; i < n * k; i++) b[sh + i] = Math.min(255, Math.max(0, Math.round((cloud.sh[i] + 128) / coarse) * coarse));
  return out;
}
export const packSpz = (cloud: SplatCloud, options?: SpzOptions): Promise<ArrayBuffer> => gzip(writeSpz(cloud, options));
