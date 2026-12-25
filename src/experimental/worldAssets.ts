import { inspectGlb } from './glb';
import type { ModelAsset } from './project';
import type { SceneDocument, SceneNode } from './scene';

/**
 * Imported GLB models in Studio worlds.
 *
 * A model is stored once per world, however many objects and tiles use it. Its ID is the SHA-256
 * of its bytes, so importing the same file twice, in two tiles or from two archives, yields one
 * asset, and a stored or archived copy can be verified against its own name. Object nodes refer to
 * it through `SceneNode.model`, exactly as in single-scene projects.
 *
 * Storage holds the GLB as base64 text under `asset:<id>`, beside the tile blobs, so every
 * `WorldStore` (IndexedDB, memory, files, a server) keeps working with string values.
 */
export const ASSET_ID = /^glb-[0-9a-f]{64}$/;
export const ASSET_LIMITS = {
  /** Largest single GLB, in bytes. */
  assetBytes: 32 << 20,
  /** Most models one world may reference. */
  assets: 512,
  /** All referenced models together, in bytes. */
  totalBytes: 256 << 20,
  nameLength: 120,
};
export interface AssetEntry {
  /** `glb-` and the SHA-256 of the bytes, in hex. */
  id: string;
  /** File name shown in the editor. Not part of the identity. */
  name: string;
  /** Size of the GLB in bytes. */
  bytes: number;
}
export const assetKey = (id: string) => 'asset:' + id;
export const isAssetId = (id: unknown): id is string => typeof id === 'string' && ASSET_ID.test(id);

/** A model file is missing, damaged or not a supported GLB. */
export class AssetError extends Error {
  constructor(
    message: string,
    readonly id?: string,
  ) {
    super(message);
    this.name = 'AssetError';
  }
}

export function validateAssetEntry(e: AssetEntry) {
  if (!e || !isAssetId(e.id)) throw new AssetError('Invalid model ID');
  if (typeof e.name !== 'string' || !e.name.trim() || e.name.length > ASSET_LIMITS.nameLength)
    throw new AssetError('Invalid model name', e.id);
  if (!Number.isSafeInteger(e.bytes) || e.bytes < 20 || e.bytes > ASSET_LIMITS.assetBytes)
    throw new AssetError('Invalid model size', e.id);
  return e;
}
/** Check the set of models a world lists: valid entries, no duplicates, within the limits. */
export function validateAssetList(list: AssetEntry[]) {
  if (!Array.isArray(list)) throw new AssetError('Invalid model list');
  if (list.length > ASSET_LIMITS.assets) throw new AssetError(`More than ${ASSET_LIMITS.assets} models`);
  const seen = new Set<string>();
  let total = 0;
  for (const e of list) {
    validateAssetEntry(e);
    if (seen.has(e.id)) throw new AssetError('Model listed twice', e.id);
    seen.add(e.id);
    total += e.bytes;
  }
  if (total > ASSET_LIMITS.totalBytes) throw new AssetError('The models exceed the 256 MiB limit per world');
  return list;
}

/** Model IDs referenced by a tile's nodes, sorted and without duplicates. */
export function nodeAssets(nodes: readonly SceneNode[]) {
  const ids = new Set<string>();
  for (const n of nodes) if (n.model !== undefined) ids.add(n.model);
  return [...ids].sort();
}

// ---- encoding ----------------------------------------------------------------------------
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** Sextet per character code; 255 marks characters that are not base64. */
const lookup = new Uint8Array(256).fill(255);
for (let i = 0; i < B64.length; i++) lookup[B64.charCodeAt(i)] = i;
/** Standard base64 with padding. Uses the platform's btoa in chunks when there is one. */
export function encodeAsset(data: ArrayBuffer | Uint8Array) {
  const b = data instanceof Uint8Array ? data : new Uint8Array(data);
  const parts: string[] = [];
  const chunk = 3 * 16384;
  const native = typeof btoa === 'function';
  for (let start = 0; start < b.length; start += chunk) {
    const end = Math.min(b.length, start + chunk);
    if (native) {
      parts.push(btoa(String.fromCharCode.apply(null, b.subarray(start, end) as unknown as number[])));
      continue;
    }
    let s = '';
    let i = start;
    for (; i + 2 < end; i += 3) {
      const n = (b[i] << 16) | (b[i + 1] << 8) | b[i + 2];
      s += B64[n >> 18] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
    }
    if (i < end) {
      const n = (b[i] << 16) | ((i + 1 < end ? b[i + 1] : 0) << 8);
      s += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < end ? B64[(n >> 6) & 63] : '=') + '=';
    }
    parts.push(s);
  }
  return parts.join('');
}
/** Strict base64 decoding in one linear pass (a validating regular expression overflows the
 * stack on multi-megabyte models). */
export function decodeAsset(text: string, id?: string): ArrayBuffer {
  const invalid = () => new AssetError('The model data is not valid base64', id);
  if (typeof text !== 'string' || text.length % 4) throw invalid();
  const pad = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((text.length / 4) * 3 - pad);
  const end = text.length - pad;
  let o = 0;
  for (let i = 0; i < text.length; i += 4) {
    let n = 0;
    for (let j = 0; j < 4; j++) {
      const k = i + j;
      const c = k < end ? text.charCodeAt(k) : 65; // padding decodes as zero bits
      const v = c < 256 ? lookup[c] : 255;
      if (v === 255) throw invalid();
      n = (n << 6) | v;
    }
    out[o++] = n >> 16;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out.buffer;
}
/** Size in bytes of the data a base64 text decodes to. */
export const decodedSize = (text: string) =>
  (text.length / 4) * 3 - (text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0);

// ---- hashing -----------------------------------------------------------------------------
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98,
  0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8,
  0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819,
  0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
  0xc67178f2,
]);
/** Plain SHA-256, used where WebCrypto is unavailable (plain-HTTP pages on a LAN address). */
export function sha256Sync(data: ArrayBuffer | Uint8Array) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const bits = bytes.length * 8;
  const padded = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bits / 2 ** 32));
  view.setUint32(padded.length - 4, bits >>> 0);
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15],
        b = w[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const t1 = (hh + S1 + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    h[0] += a;
    h[1] += b;
    h[2] += c;
    h[3] += d;
    h[4] += e;
    h[5] += f;
    h[6] += g;
    h[7] += hh;
  }
  return [...h].map((v) => v.toString(16).padStart(8, '0')).join('');
}
/** The SHA-256 of some bytes, in hex. Works without WebCrypto, more slowly. */
export async function sha256Hex(data: ArrayBuffer) {
  const subtle = globalThis.crypto?.subtle;
  if (subtle)
    try {
      const d = new Uint8Array(await subtle.digest('SHA-256', data));
      return [...d].map((v) => v.toString(16).padStart(2, '0')).join('');
    } catch {
      // Fall through: some insecure contexts expose subtle but refuse to digest.
    }
  return sha256Sync(data);
}
/** Content ID of a GLB. */
export async function assetId(data: ArrayBuffer) {
  return 'glb-' + (await sha256Hex(data));
}

/**
 * Check bytes before they enter a world: size, a structurally valid self-contained GLB 2
 * (no external files) and, with `id`, that they are the model that ID names.
 * Returns the content ID.
 */
export async function verifyAsset(data: ArrayBuffer, id?: string) {
  if (!(data instanceof ArrayBuffer)) throw new AssetError('Expected GLB bytes', id);
  if (data.byteLength > ASSET_LIMITS.assetBytes)
    throw new AssetError(`The model is larger than the ${ASSET_LIMITS.assetBytes >> 20} MiB limit`, id);
  // Checksum first: damaged data should read as damaged, not as an unsupported file.
  const actual = await assetId(data);
  if (id !== undefined && actual !== id)
    throw new AssetError('The model data is damaged: its checksum does not match', id);
  try {
    inspectGlb(data);
  } catch (e) {
    throw new AssetError('Not a supported GLB: ' + (e as Error).message, id);
  }
  return actual;
}

/**
 * A single-scene project's models keyed by content instead of by import: node references are
 * rewritten to content IDs, and two imports of the same file collapse into one model.
 */
export async function contentAddressProject(scene: SceneDocument, models: ReadonlyMap<string, ModelAsset>) {
  const ids = new Map<string, string>();
  const assets = new Map<string, { entry: AssetEntry; data: string }>();
  for (const [key, asset] of models) {
    const id = await verifyAsset(asset.data);
    ids.set(key, id);
    if (!assets.has(id))
      assets.set(id, {
        entry: validateAssetEntry({ id, name: asset.name.trim().slice(0, ASSET_LIMITS.nameLength), bytes: asset.data.byteLength }),
        data: encodeAsset(asset.data),
      });
  }
  const out: SceneDocument = structuredClone(scene);
  for (const n of out.nodes)
    if (n.model !== undefined) {
      const id = ids.get(n.model);
      if (!id) throw new AssetError('Missing model ' + n.model, n.model);
      n.model = id;
    }
  validateAssetList([...assets.values()].map((a) => a.entry));
  return { scene: out, assets: [...assets.values()] };
}
