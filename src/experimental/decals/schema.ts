/**
 * Plain JSON v1 schema & validator for persistent lit placed decals (`docs/roadmap/decals.md`).
 * Shared between games and Studio (Job 326).
 */

export const PLACED_DECAL_SCHEMA_VERSION = 1 as const;

export interface PlacedDecalEntry {
  readonly id: string;
  readonly col: number;
  readonly row: number;
  readonly defaultSize?: readonly [number, number, number];
  readonly defaultLayer?: number;
}

export interface PlacedDecalAtlas {
  readonly id: string;
  readonly albedo: string;
  readonly normal?: string | null;
  readonly roughness?: string | null;
  readonly cols: number;
  readonly rows: number;
  readonly entries: readonly PlacedDecalEntry[];
}

export interface PlacedDecalImage {
  readonly id: string;
  readonly albedo: string;
  readonly normal?: string | null;
  readonly roughness?: string | null;
}

export interface PlacedDecalSpec {
  readonly id: string;
  readonly kind: string;
  readonly position: readonly [number, number, number];
  readonly normal: readonly [number, number, number];
  /** Roll around `normal` in radians (default `0`). */
  readonly angle?: number;
  /** Projection OBB `[width, height, depth]` in world metres. */
  readonly size: readonly [number, number, number];
  /** Draw/bias stacking order (`0..15`, default `0`). */
  readonly layer?: number;
  readonly opacity?: number;
  /** sRGB hex tint (`#rrggbb`, default `#ffffff`). */
  readonly tint?: string;
  /** Deterministic wear/edge breakup (`0..1`, default `0`). */
  readonly wear?: number;
  /** Integer seed for repeatable wear/variation (default `1`). */
  readonly seed?: number;
  readonly fadeStart?: number;
  readonly fadeEnd?: number;
  /** Optional whitelist of mesh/material names. */
  readonly targets?: readonly string[];
  /** Allow clipping onto meshes tagged `userData.isMover === true` (default `false`). */
  readonly includeMovers?: boolean;
}

export interface PlacedDecalFile {
  readonly version: 1;
  readonly atlas: PlacedDecalAtlas;
  readonly images?: readonly PlacedDecalImage[];
  readonly decals: readonly PlacedDecalSpec[];
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function isVec3(v: unknown): v is [number, number, number] {
  return Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x));
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

/** Validate and normalize an untrusted JSON value into a {@link PlacedDecalFile}. Throws on invalid schema/version. */
export function parsePlacedDecalFile(raw: unknown): PlacedDecalFile {
  if (!raw || typeof raw !== 'object') throw new Error('Placed decal JSON must be an object.');
  const o = raw as Record<string, unknown>;
  if (o.version !== PLACED_DECAL_SCHEMA_VERSION) {
    throw new Error(`Unsupported placed decal schema version: ${String(o.version)} (expected ${PLACED_DECAL_SCHEMA_VERSION}).`);
  }
  const a = o.atlas as Record<string, unknown> | undefined;
  if (!a || typeof a.id !== 'string' || !a.id || typeof a.albedo !== 'string' || !a.albedo) {
    throw new Error('Placed decal atlas requires non-empty `id` and `albedo`.');
  }
  const cols = Number(a.cols);
  const rows = Number(a.rows);
  if (!Number.isInteger(cols) || cols < 1 || !Number.isInteger(rows) || rows < 1) {
    throw new Error('Placed decal atlas `cols` and `rows` must be positive integers.');
  }
  if (!Array.isArray(a.entries) || a.entries.length === 0) {
    throw new Error('Placed decal atlas requires at least one entry.');
  }
  const knownKinds = new Set<string>();
  const entries: PlacedDecalEntry[] = a.entries.map((e, i) => {
    const rec = e as Record<string, unknown>;
    if (!rec || typeof rec.id !== 'string' || !rec.id) throw new Error(`Atlas entry #${i} missing id.`);
    const col = Number(rec.col);
    const row = Number(rec.row);
    if (!Number.isInteger(col) || col < 0 || col >= cols || !Number.isInteger(row) || row < 0 || row >= rows) {
      throw new Error(`Atlas entry "${rec.id}" cell (${col}, ${row}) out of bounds for ${cols}x${rows}.`);
    }
    knownKinds.add(rec.id);
    return {
      id: rec.id,
      col,
      row,
      ...(isVec3(rec.defaultSize) ? { defaultSize: rec.defaultSize } : {}),
      ...(typeof rec.defaultLayer === 'number' ? { defaultLayer: Math.max(0, Math.min(15, Math.round(rec.defaultLayer))) } : {}),
    };
  });

  const images: PlacedDecalImage[] = [];
  if (Array.isArray(o.images)) {
    for (let i = 0; i < o.images.length; i++) {
      const rec = o.images[i] as Record<string, unknown>;
      if (!rec || typeof rec.id !== 'string' || !rec.id || typeof rec.albedo !== 'string' || !rec.albedo) {
        throw new Error(`Custom decal image #${i} requires id and albedo.`);
      }
      knownKinds.add(rec.id);
      images.push({
        id: rec.id,
        albedo: rec.albedo,
        normal: typeof rec.normal === 'string' ? rec.normal : null,
        roughness: typeof rec.roughness === 'string' ? rec.roughness : null,
      });
    }
  }

  if (!Array.isArray(o.decals)) throw new Error('Placed decal JSON requires a `decals` array.');
  const seenIds = new Set<string>();
  const decals: PlacedDecalSpec[] = o.decals.map((d, i) => {
    const rec = d as Record<string, unknown>;
    if (!rec || typeof rec.id !== 'string' || !rec.id) throw new Error(`Decal #${i} missing id.`);
    if (seenIds.has(rec.id)) throw new Error(`Duplicate decal id "${rec.id}".`);
    seenIds.add(rec.id);
    if (typeof rec.kind !== 'string' || !knownKinds.has(rec.kind)) {
      throw new Error(`Decal "${rec.id}" references unknown kind "${String(rec.kind)}".`);
    }
    if (!isVec3(rec.position)) throw new Error(`Decal "${rec.id}" requires numeric position [x,y,z].`);
    if (!isVec3(rec.normal)) throw new Error(`Decal "${rec.id}" requires numeric normal [nx,ny,nz].`);
    const nLen = Math.hypot(rec.normal[0], rec.normal[1], rec.normal[2]);
    if (nLen < 1e-5) throw new Error(`Decal "${rec.id}" has zero-length normal.`);
    if (!isVec3(rec.size) || rec.size[0] <= 0 || rec.size[1] <= 0 || rec.size[2] <= 0) {
      throw new Error(`Decal "${rec.id}" requires positive size [w,h,d].`);
    }
    const tint = rec.tint === undefined ? '#ffffff' : String(rec.tint);
    if (!HEX_RE.test(tint)) throw new Error(`Decal "${rec.id}" invalid tint "${tint}" (expected #rrggbb).`);
    const layer = rec.layer === undefined ? 0 : Math.max(0, Math.min(15, Math.round(Number(rec.layer))));
    const fadeStart = typeof rec.fadeStart === 'number' && Number.isFinite(rec.fadeStart) ? Math.max(0, rec.fadeStart) : 28;
    const fadeEnd = typeof rec.fadeEnd === 'number' && Number.isFinite(rec.fadeEnd) ? Math.max(fadeStart + 0.1, rec.fadeEnd) : Math.max(fadeStart + 1, 48);
    return {
      id: rec.id,
      kind: rec.kind,
      position: [rec.position[0], rec.position[1], rec.position[2]],
      normal: [rec.normal[0] / nLen, rec.normal[1] / nLen, rec.normal[2] / nLen],
      angle: typeof rec.angle === 'number' && Number.isFinite(rec.angle) ? rec.angle : 0,
      size: [rec.size[0], rec.size[1], rec.size[2]],
      layer,
      opacity: rec.opacity === undefined ? 1 : clamp01(Number(rec.opacity)),
      tint,
      wear: rec.wear === undefined ? 0 : clamp01(Number(rec.wear)),
      seed: typeof rec.seed === 'number' && Number.isFinite(rec.seed) ? Math.floor(rec.seed) : 1,
      fadeStart,
      fadeEnd,
      ...(Array.isArray(rec.targets) ? { targets: rec.targets.map(String) } : {}),
      includeMovers: rec.includeMovers === true,
    };
  });

  return {
    version: PLACED_DECAL_SCHEMA_VERSION,
    atlas: {
      id: a.id,
      albedo: a.albedo,
      normal: typeof a.normal === 'string' ? a.normal : null,
      roughness: typeof a.roughness === 'string' ? a.roughness : null,
      cols,
      rows,
      entries,
    },
    ...(images.length ? { images } : {}),
    decals,
  };
}

/** Parse `#rrggbb` into linear RGB floats `[0..1]`. */
export function hexToLinearRgb(hex: string): [number, number, number] {
  const s = hex.startsWith('#') ? hex.slice(1) : hex;
  const n = parseInt(s, 16);
  const toLin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return [toLin(((n >> 16) & 255) / 255), toLin(((n >> 8) & 255) / 255), toLin((n & 255) / 255)];
}
