/** Self-contained assignments travel through the existing scene and material formats. */
export const maps = [
  'color',
  'normal',
  'roughness',
  'metalness',
  'occlusion',
  'height',
  'glow',
  'opacity',
  'orm',
] as const;
export type MapName = (typeof maps)[number];
export interface MapImage {
  width: number;
  height: number;
  data: string;
}
export const ranges = {
  tileMeters: [0.01, 100],
  rotation: [-180, 180],
  roughness: [0, 1],
  metalness: [0, 1],
  clearcoat: [0, 1],
  clearcoatRoughness: [0, 1],
  sheen: [0, 1],
  transmission: [0, 1],
  thickness: [0, 10],
  ior: [1, 2.5],
  iridescence: [0, 1],
  anisotropy: [0, 1],
  glow: [0, 12],
  normalStrength: [0, 4],
  occlusionStrength: [0, 1],
  relief: [0, 1],
  sssMm: [0, 32],
} as const;
export type Parameter = keyof typeof ranges;
export type Finish = Partial<Record<Parameter, number>> & {
  color?: string;
  /** Retain the source recipe's pattern until replaced by a picture. */
  plain?: boolean;
  directX?: boolean;
  images?: Partial<Record<MapName, MapImage>>;
};
export const imageEdge = 1024;
const MiB = 1 << 20;
function record(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

// Check dimensions before sending a large user file to the browser decoder.
// A WebP with an extended header keeps its canvas size in VP8X.
export function dimensions(bytes: Uint8Array) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (i: number) => String.fromCharCode(...bytes.subarray(i, i + 4));
  const le24 = (i: number) => d.getUint16(i, true) + d.getUint8(i + 2) * 65536;
  if (bytes.length >= 24 && d.getUint32(0) === 0x89504e47 && d.getUint32(4) === 0x0d0a1a0a && tag(12) === 'IHDR')
    return { width: d.getUint32(16), height: d.getUint32(20), type: 'png' };
  if (bytes.length >= 30 && tag(0) === 'RIFF' && tag(8) === 'WEBP') {
    const mode = tag(12);
    if (mode === 'VP8X') {
      if (bytes[20] & 2) throw Error('Choose a still image.');
      return { width: le24(24) + 1, height: le24(27) + 1, type: 'webp' };
    }
    if (mode === 'VP8L' && bytes[20] === 47) {
      const bits = d.getUint32(21, true);
      return { width: (bits & 16383) + 1, height: ((bits >>> 14) & 16383) + 1, type: 'webp' };
    }
    if (mode === 'VP8 ')
      return { width: d.getUint16(26, true) & 16383, height: d.getUint16(28, true) & 16383, type: 'webp' };
  }
  if (bytes.length >= 12 && d.getUint16(0) === 0xffd8) {
    for (let i = 2; i + 9 < bytes.length && bytes[i] === 255;) {
      const marker = bytes[++i];
      if (marker === 255) continue;
      const size = d.getUint16(++i);
      if (size < 2 || marker === 218) break;
      if ([192, 193, 194].includes(marker))
        return { width: d.getUint16(i + 5), height: d.getUint16(i + 3), type: 'jpeg' };
      i += size;
    }
  }
  throw Error('Choose a PNG, JPEG or WebP picture.');
}
function checkedImage(value: unknown): MapImage {
  if (
    !record(value) ||
    Object.keys(value).length !== 3 ||
    typeof value.data !== 'string' ||
    value.data.length > 6 * MiB
  )
    throw Error('Invalid or oversized material picture');
  const data = value.data,
    prefix = /^data:image\/(png|webp|jpeg);base64,/.exec(data);
  if (!prefix) throw Error('Material pictures must be embedded');
  const content = data.slice(prefix[0].length);
  if (content.length % 4 || !/^[a-z0-9+/]+={0,2}$/i.test(content)) throw Error('Damaged material picture');
  const { width, height, type } = dimensions(Uint8Array.from(atob(content.slice(0, 256)), (c) => c.charCodeAt(0)));
  if (
    width !== value.width ||
    height !== value.height ||
    type !== prefix[1] ||
    !width ||
    !height ||
    Math.max(width, height) > imageEdge
  )
    throw Error('Invalid material picture dimensions');
  return { width, height, data };
}

export function canonicalFinish(input: unknown): Finish {
  if (!record(input)) throw Error('Invalid material settings');
  const out: Finish = {};
  for (const name of Object.keys(input))
    if (
      !Object.prototype.hasOwnProperty.call(ranges, name) &&
      !['plain', 'directX', 'color', 'images'].includes(name)
    )
      throw Error('Unknown material setting ' + name);
  for (const key of Object.keys(ranges) as Parameter[]) {
    const v = input[key];
    if (v === undefined) continue;
    const [lo, hi] = ranges[key];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw Error('Invalid ' + key);
    out[key] = v;
  }
  if (input.color !== undefined) {
    if (typeof input.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(input.color))
      throw Error('Invalid finish color');
    out.color = input.color.toLowerCase();
  }
  for (const flag of ['plain', 'directX'] as const)
    if (input[flag] !== undefined) {
      if (typeof input[flag] !== 'boolean') throw Error('Invalid ' + flag);
      out[flag] = input[flag];
    }
  if (input.images !== undefined) {
    const images = input.images;
    if (!record(images) || Object.keys(images).some((key) => !maps.includes(key as MapName)))
      throw Error('Invalid material maps');
    out.images = {};
    let size = 0;
    for (const key of maps)
      if (images[key] !== undefined) {
        const image = checkedImage(images[key]);
        size += image.data.length;
        if (size > 24 * MiB) throw Error('This set is too large. Use smaller pictures.');
        out.images[key] = image;
      }
  }
  return out;
}

export function matchMap(name: string): { slot?: MapName; directX: boolean } {
  const base = name
    .split(/[\\/]/)
    .pop()!
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[_-]\d+k$/, '')
    .replace(/[^a-z0-9]/g, '');
  const patterns: [MapName, RegExp][] = [
    ['orm', /orm(?:\d+k?)?$|arm$|occlusionroughnessmetal(lic|ness)?/],
    ['normal', /(?:normal|nrm|nor)(?:directx|dx|gl|opengl)?$/],
    ['roughness', /rough(?:ness)?$/],
    ['metalness', /metal(?:lic|ness)?$/],
    ['occlusion', /(?:occlusion|ao)(?:\d+k?)?$/],
    ['height', /(?:displacement|displace|height|bump|disp)$/],
    ['glow', /(?:emissive|emission|glow)$/],
    ['opacity', /(?:alpha|opacity|mask)$/],
    ['color', /(?:color|colour|albedo|diffuse|diff)$/],
  ];
  return { slot: patterns.find(([, r]) => r.test(base))?.[0], directX: /(normal|nrm|nor)(directx|dx)/.test(base) };
}

export function activeMap(f: Finish, key: MapName, phone: boolean) {
  const images = f.images;
  if (!images?.[key]) return false;
  if (key === 'height') return !phone && f.relief !== 0;
  if (key === 'normal') return f.normalStrength !== 0;
  if (key === 'glow') return f.glow !== 0;
  if (key === 'occlusion') return f.occlusionStrength !== 0;
  if (key === 'orm')
    return !images.roughness || !images.metalness || (!images.occlusion && f.occlusionStrength !== 0);
  return true;
}

export function textureBytes(f: Finish, phone: boolean) {
  const unique = new Map<string, number>();
  for (const key of maps) {
    const image = f.images?.[key];
    if (!image || !activeMap(f, key, phone)) continue;
    const id = (key === 'color' ? 's' : 'l') + image.data;
    let w = image.width,
      h = image.height,
      size = 0;
    for (;;) {
      size += w * h * 4;
      if (w === 1 && h === 1) break;
      w = Math.max(1, w >> 1);
      h = Math.max(1, h >> 1);
    }
    unique.set(id, size);
  }
  return [...unique.values()].reduce((n, v) => n + v, 0);
}
