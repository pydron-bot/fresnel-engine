import { ENGINE_VERSION } from '../version';
import { segments, stride } from './landscape';
import {
  WORLD_FORMAT,
  blobKey,
  commitManifest,
  contentHash,
  encodeTile,
  newWorldId,
  pinBlobs,
  tileAt,
  tileKey,
  validateManifest,
  withExclusive,
  type StudioTile,
  type TileKey,
  type WorldManifest,
  type WorldSnapshot,
  type WorldStore,
} from './worldTiles';
import { ASSET_LIMITS, AssetError, assetKey, decodeAsset, decodedSize, isAssetId, nodeAssets, verifyAsset } from './worldAssets';

/**
 * Single-file world archives (`.fworld`): every tile of a world, loaded or not, in one file.
 *
 * The file is newline-delimited JSON, gzip-compressed when the platform can compress:
 *
 *   line 1      header: format, version, engine, world name, id, generation, spawn, the
 *               tile list as [x, z, rev, bytes, objects] and, from version 2, the model list
 *               as [id, name, bytes]
 *   one line    per model, in header order (version 2): {"asset": id, "glb": "<base64>"}
 *   one line    per tile, in header order: {"rev": "...", "tile": <the stored tile text>}
 *   last line   {"end": tileCount, "digest": hash of the header line and every rev}
 *
 * A world without models is written as version 1, byte for byte as before, so older Fresnel
 * releases still read it. Model IDs are SHA-256 content hashes, so each model line is verified
 * against its own ID; the header line, which the digest covers, fixes which models belong.
 *
 * Tiles are embedded exactly as storage holds them, so `rev` is the same content hash that
 * names the tile in a world store and import can verify each tile on its own. Reading and
 * writing are streamed one tile at a time; neither side holds the whole world in memory.
 */
export const ARCHIVE_FORMAT = 'fresnel-world-archive';
export const ARCHIVE_VERSION = 2;
export const ARCHIVE_EXTENSION = '.fworld';
export const ARCHIVE_LIMITS = {
  tiles: 16384,
  nameLength: 200,
  headerBytes: 4 << 20,
  tileBytes: 16 << 20,
  /** Uncompressed. Also bounds what a small compressed file may expand to. */
  totalBytes: 1 << 30,
  /** Models per world, bytes per model and for all models (decoded). */
  assets: ASSET_LIMITS.assets,
  assetBytes: ASSET_LIMITS.assetBytes,
  assetTotalBytes: ASSET_LIMITS.totalBytes,
};
const assetLineBytes = Math.ceil(ARCHIVE_LIMITS.assetBytes / 3) * 4 + 256;

type HeaderTile = [x: number, z: number, rev: string, bytes: number, objects: number];
type HeaderAsset = [id: string, name: string, bytes: number];
export interface ArchiveHeader {
  format: typeof ARCHIVE_FORMAT;
  version: number;
  engine: string;
  exported: string;
  world: {
    name: string;
    id?: string;
    generation: number;
    spawn: [number, number];
    origin?: WorldManifest['origin'];
  };
  tiles: HeaderTile[];
  /** Version 2 and later, only when the world uses models. */
  assets?: HeaderAsset[];
}
export interface ArchiveProgress {
  phase: 'export' | 'check' | 'write';
  done: number;
  total: number;
}
export interface ArchiveOptions {
  onProgress?: (p: ArchiveProgress) => void;
  signal?: AbortSignal;
}

/** The archive is malformed, damaged or unsupported. Nothing was written. */
export class ArchiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ArchiveError';
  }
}
const bad = (m: string) => new ArchiveError(m);
const digestOf = (headerLine: string, revs: string[]) => contentHash(headerLine + '\n' + revs.join('\n'));
const aborted = (signal?: AbortSignal) => {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
};
const yieldNow = () => new Promise<void>((r) => setTimeout(r, 0));

// ---- export ------------------------------------------------------------------------------
export interface ExportReport {
  blob: Blob;
  fileName: string;
  tiles: number;
  objects: number;
  /** Models embedded, and their size in bytes. */
  assets: number;
  assetBytes: number;
  /** Uncompressed size. `blob.size` is the file size. */
  bytes: number;
  compressed: boolean;
  /** Tiles taken from memory (loaded, possibly unsaved) and from storage. */
  fromMemory: number;
  fromStore: number;
  ms: number;
}
/**
 * Write a world snapshot to one file. Take the snapshot with `doc.snapshot()` right before:
 * it is synchronous, so edits made during the export are not included and stay unsaved in the
 * document. Tiles that are not in the snapshot's texts are read from `store` by revision.
 */
export async function exportWorld(
  store: WorldStore,
  snap: WorldSnapshot,
  opts: ArchiveOptions & { compress?: boolean } = {},
): Promise<ExportReport> {
  const t0 = performance.now();
  const m = validateManifest(structuredClone(snap.manifest));
  const assets = m.assets ?? [];
  const header: ArchiveHeader = {
    format: ARCHIVE_FORMAT,
    version: assets.length ? 2 : 1,
    engine: ENGINE_VERSION,
    exported: new Date().toISOString(),
    world: {
      name: m.name,
      ...(m.id ? { id: m.id } : {}),
      generation: m.generation,
      spawn: m.spawn,
      ...(m.origin ? { origin: m.origin } : {}),
    },
    tiles: m.tiles.map((e) => [e.x, e.z, e.rev, e.bytes, e.nodes]),
    ...(assets.length ? { assets: assets.map((a): HeaderAsset => [a.id, a.name, a.bytes]) } : {}),
  };
  if (header.tiles.some((t) => !t[2])) throw Error('The snapshot names a tile without content');
  // Saves made while this runs must not collect the tiles and models it still has to read.
  const release = pinBlobs(store, [
    ...m.tiles.filter((e) => !snap.texts.has(tileKey(e.x, e.z))).map((e) => blobKey(tileKey(e.x, e.z), e.rev)),
    ...assets.filter((a) => !snap.assetTexts?.has(a.id)).map((a) => assetKey(a.id)),
  ]);
  try {
    return await writeArchive(store, snap, m, header, opts, t0);
  } finally {
    release();
  }
}
async function writeArchive(
  store: WorldStore,
  snap: WorldSnapshot,
  m: WorldManifest,
  header: ArchiveHeader,
  opts: ArchiveOptions & { compress?: boolean },
  t0: number,
): Promise<ExportReport> {
  const headerLine = JSON.stringify(header);
  const chunks: Blob[] = [];
  let batch: string[] = [headerLine, '\n'];
  let bytes = headerLine.length + 1,
    fromMemory = 0,
    fromStore = 0,
    objects = 0,
    assetBytes = 0;
  // Models first, so an importer can store them before the tiles that use them.
  const models = m.assets ?? [];
  for (let i = 0; i < models.length; i++) {
    aborted(opts.signal);
    const a = models[i];
    const text = snap.assetTexts?.get(a.id) ?? (await store.get(assetKey(a.id)));
    if (text === undefined)
      throw new AssetError(`Model ${a.name} is missing from storage, so the world cannot be exported whole. Import the model again.`, a.id);
    if (decodedSize(text) !== a.bytes) throw new AssetError(`Model ${a.name} is damaged in storage`, a.id);
    // Only ship verified models: a damaged blob would make the whole file unimportable.
    try {
      await verifyAsset(decodeAsset(text, a.id), a.id);
    } catch (e) {
      throw new AssetError(`Model ${a.name} is damaged in storage (${(e as Error).message})`, a.id);
    }
    batch.push(`{"asset":${JSON.stringify(a.id)},"glb":"`, text, '"}\n');
    bytes += text.length + a.id.length + 22;
    assetBytes += a.bytes;
    chunks.push(new Blob(batch));
    batch = [];
  }
  // Unloaded tiles are read in groups: one storage round trip per group, not per tile.
  const group = 32;
  let fetched = new Map<string, string | undefined>();
  for (let i = 0; i < m.tiles.length; i++) {
    aborted(opts.signal);
    const e = m.tiles[i],
      key = tileKey(e.x, e.z);
    if (i % group === 0) {
      const want = m.tiles
        .slice(i, i + group)
        .filter((t) => !snap.texts.has(tileKey(t.x, t.z)))
        .map((t) => blobKey(tileKey(t.x, t.z), t.rev));
      const got = store.getAll ? await store.getAll(want) : await Promise.all(want.map((k) => store.get(k)));
      fetched = new Map(want.map((k, j) => [k, got[j]]));
    }
    let text = snap.texts.get(key);
    if (text !== undefined) fromMemory++;
    else {
      text = fetched.get(blobKey(key, e.rev));
      if (text === undefined) throw Error(`Tile ${key} was replaced in storage during the export. Export again.`);
      fromStore++;
    }
    if (contentHash(text) !== e.rev) throw Error(`Tile ${key} does not match its checksum; it may be damaged`);
    objects += e.nodes;
    const line = `{"rev":${JSON.stringify(e.rev)},"tile":${text}}\n`;
    batch.push(line);
    bytes += line.length;
    // Hand finished lines to the Blob in groups so the strings can be collected.
    if (batch.length >= 32) {
      chunks.push(new Blob(batch));
      batch = [];
    }
    opts.onProgress?.({ phase: 'export', done: i + 1, total: m.tiles.length });
    if (i % 16 === 15) await yieldNow();
  }
  const end =
    JSON.stringify({
      end: m.tiles.length,
      digest: digestOf(
        headerLine,
        m.tiles.map((e) => e.rev),
      ),
    }) + '\n';
  batch.push(end);
  bytes += end.length;
  chunks.push(new Blob(batch));
  let blob = new Blob(chunks, { type: 'application/x-ndjson' });
  const compressed = opts.compress !== false && typeof CompressionStream !== 'undefined';
  if (compressed)
    blob = new Blob([await new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob()], {
      type: 'application/gzip',
    });
  const slug =
    m.name
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'world';
  return {
    blob,
    fileName: slug + ARCHIVE_EXTENSION,
    tiles: m.tiles.length,
    objects,
    assets: models.length,
    assetBytes,
    bytes,
    compressed,
    fromMemory,
    fromStore,
    ms: performance.now() - t0,
  };
}

// ---- reading -----------------------------------------------------------------------------
/** Lines of a plain or gzip archive, with size limits applied before a line is buffered whole. */
async function* readLines(
  blob: Blob,
  signal?: AbortSignal,
  /** Model lines that follow the header; set once the header is parsed. */
  layout: { assets: number } = { assets: 0 },
): AsyncGenerator<string> {
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  let stream = blob.stream() as ReadableStream<Uint8Array>;
  if (head[0] === 0x1f && head[1] === 0x8b) {
    if (typeof DecompressionStream === 'undefined') throw bad('This browser cannot read compressed world files');
    stream = stream.pipeThrough(new DecompressionStream('gzip') as unknown as TransformStream<Uint8Array, Uint8Array>);
  }
  const reader = stream
    .pipeThrough(new TextDecoderStream('utf-8', { fatal: true }) as unknown as TransformStream<Uint8Array, string>)
    .getReader();
  let buf = '',
    total = 0,
    lineBytes = 0,
    lines = 0;
  const encoder = new TextEncoder();
  // TextDecoderStream produces complete code points. Count their original UTF-8 bytes even
  // when a single chunk contains both an entire record and the following newline.
  function append(part: string) {
    const bytes = /[^\x00-\x7f]/.test(part) ? encoder.encode(part).length : part.length;
    total += bytes;
    if (total > ARCHIVE_LIMITS.totalBytes) throw bad('The world is larger than the 1 GiB import limit');
    lineBytes += bytes;
    const model = lines > 0 && lines <= layout.assets;
    if (
      lineBytes >
      (lines === 0 ? ARCHIVE_LIMITS.headerBytes : model ? assetLineBytes : ARCHIVE_LIMITS.tileBytes + 256)
    )
      throw bad(
        lines === 0
          ? 'Not a world file, or its header is too large'
          : model
            ? 'A model record is too large'
            : 'A tile record is too large',
      );
    buf += part;
  }
  try {
    for (;;) {
      aborted(signal);
      let chunk: ReadableStreamReadResult<string>;
      try {
        chunk = await reader.read();
      } catch (e) {
        throw bad('The file is damaged or truncated (' + ((e as Error).message || 'unreadable data') + ')');
      }
      if (chunk.done) break;
      let start = 0;
      const text = chunk.value;
      for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', start)) {
        total++; // newline
        append(text.slice(start, i));
        yield buf;
        lines++;
        buf = '';
        lineBytes = 0;
        start = i + 1;
      }
      append(text.slice(start));
    }
    if (buf.length) yield buf;
  } finally {
    reader.cancel().catch(() => {});
  }
}
function parseJson(line: string, what: string) {
  try {
    return JSON.parse(line) as unknown;
  } catch {
    throw bad(`The ${what} is not valid JSON; the file is damaged or truncated`);
  }
}
const isInt = (v: unknown, lim: number) => Number.isSafeInteger(v) && Math.abs(v as number) <= lim;
function parseHeader(line: string): ArchiveHeader {
  const h = parseJson(line.replace(/^\uFEFF/, ''), 'header') as Partial<ArchiveHeader> & Record<string, unknown>;
  if (!h || typeof h !== 'object' || h.format !== ARCHIVE_FORMAT) {
    if (h && typeof h === 'object' && 'nodes' in h) throw bad('This is a single scene, not a world. Use Import scene.');
    throw bad('Not a Fresnel world file');
  }
  if (!Number.isSafeInteger(h.version) || (h.version as number) < 1) throw bad('Invalid archive version');
  if ((h.version as number) > ARCHIVE_VERSION)
    throw bad(
      `This world was exported by a newer Fresnel (archive version ${h.version}). Update Fresnel to import it.`,
    );
  const w = h.world;
  if (typeof h.engine !== 'string' || typeof h.exported !== 'string' || !w || typeof w !== 'object')
    throw bad('Invalid archive header');
  if (typeof w.name !== 'string' || !w.name.trim() || w.name.length > ARCHIVE_LIMITS.nameLength)
    throw bad('Invalid world name');
  if (w.id !== undefined && (typeof w.id !== 'string' || !w.id || w.id.length > 100)) throw bad('Invalid world id');
  if (!isInt(w.generation, Number.MAX_SAFE_INTEGER) || w.generation < 0) throw bad('Invalid world generation');
  if (!Array.isArray(w.spawn) || w.spawn.length !== 2 || !w.spawn.every(Number.isFinite)) throw bad('Invalid spawn');
  if (!Array.isArray(h.tiles) || !h.tiles.length) throw bad('The world has no tiles');
  if (h.tiles.length > ARCHIVE_LIMITS.tiles) throw bad(`The world has more than ${ARCHIVE_LIMITS.tiles} tiles`);
  const keys = new Set<TileKey>();
  let total = 0;
  for (const t of h.tiles) {
    if (
      !Array.isArray(t) ||
      t.length !== 5 ||
      !isInt(t[0], 1e5) ||
      !isInt(t[1], 1e5) ||
      typeof t[2] !== 'string' ||
      !/^[0-9a-z]{1,40}$/.test(t[2]) ||
      !isInt(t[3], ARCHIVE_LIMITS.tileBytes) ||
      t[3] < 1 ||
      !isInt(t[4], 1e7) ||
      t[4] < 0
    )
      throw bad('Invalid tile list entry ' + JSON.stringify(t).slice(0, 80));
    const k = tileKey(t[0], t[1]);
    if (keys.has(k)) throw bad('Tile ' + k + ' is listed twice');
    keys.add(k);
    total += t[3];
  }
  if (h.assets !== undefined) {
    if ((h.version as number) < 2) throw bad('A version 1 world file cannot carry models');
    if (!Array.isArray(h.assets) || !h.assets.length) throw bad('Invalid model list');
    if (h.assets.length > ARCHIVE_LIMITS.assets) throw bad(`The world has more than ${ARCHIVE_LIMITS.assets} models`);
    const ids = new Set<string>();
    let modelBytes = 0;
    for (const a of h.assets) {
      if (
        !Array.isArray(a) ||
        a.length !== 3 ||
        !isAssetId(a[0]) ||
        typeof a[1] !== 'string' ||
        !a[1].trim() ||
        a[1].length > ASSET_LIMITS.nameLength ||
        !isInt(a[2], ARCHIVE_LIMITS.assetBytes) ||
        a[2] < 20
      )
        throw bad('Invalid model list entry ' + JSON.stringify(a).slice(0, 100));
      if (ids.has(a[0])) throw bad('Model ' + a[1] + ' is listed twice');
      ids.add(a[0]);
      modelBytes += a[2];
    }
    if (modelBytes > ARCHIVE_LIMITS.assetTotalBytes)
      throw bad(`The models are larger than the ${ARCHIVE_LIMITS.assetTotalBytes >> 20} MiB limit per world`);
    total += Math.ceil(modelBytes / 3) * 4;
  }
  if (total > ARCHIVE_LIMITS.totalBytes) throw bad('The world is larger than the 1 GiB import limit');
  if (!keys.has(tileKey(...tileAt(w.spawn[0], w.spawn[1])))) throw bad('The spawn point is not on a tile');
  return h as ArchiveHeader;
}
/** Border heights and paint, compared between neighbors after every tile is read. */
function edges(t: StudioTile) {
  const { heights: h, paint: p } = t.terrain;
  const line = (i0: number, d: number) => {
    const out: number[] = [];
    for (let k = 0; k <= segments; k++) out.push(h[i0 + k * d], p[i0 + k * d]);
    return out.join(',');
  };
  return {
    north: line(0, 1),
    south: line(segments * stride, 1),
    west: line(0, stride),
    east: line(segments, stride),
  };
}

export interface ArchiveSummary {
  header: ArchiveHeader;
  name: string;
  tiles: number;
  objects: number;
  /** Uncompressed tile text. */
  bytes: number;
  /** Embedded models and their decoded size. */
  assets: number;
  assetBytes: number;
  /** Models each tile uses, for tiles that use any. */
  tileAssets: Map<TileKey, string[]>;
  digest: string;
  ms: number;
}
/**
 * Read and validate a whole archive without writing anything: format and version, sizes, the
 * tile list, every tile's checksum, terrain and objects, object hierarchy, globally unique
 * object IDs, seams between neighboring tiles, the spawn point and the end marker. Models are
 * decoded and checked against their SHA-256 IDs and parsed as self-contained GLBs; every model
 * reference must name a listed model and every listed model must be used.
 */
export function inspectArchive(blob: Blob, opts: ArchiveOptions = {}) {
  return scan(blob, 'check', opts);
}
async function scan(
  blob: Blob,
  phase: ArchiveProgress['phase'],
  opts: ArchiveOptions,
  visit?: (key: TileKey, rev: string, text: string) => Promise<void>,
  visitAsset?: (id: string, text: string) => Promise<void>,
): Promise<ArchiveSummary> {
  const t0 = performance.now();
  let header: ArchiveHeader | undefined,
    headerLine = '',
    end: { end: number; digest: string } | undefined,
    index = 0,
    objects = 0,
    bytes = 0;
  const ids = new Set<string>();
  const borders = new Map<TileKey, ReturnType<typeof edges>>();
  const revs: string[] = [];
  const layout = { assets: 0 };
  const listed = new Map<string, string>();
  const used = new Set<string>();
  const tileAssets = new Map<TileKey, string[]>();
  let modelIndex = 0,
    assetBytes = 0;
  const total = () => (header ? header.tiles.length + layout.assets : 0);
  for await (const line of readLines(blob, opts.signal, layout)) {
    if (end) {
      if (line.trim()) throw bad('Unexpected data after the end of the world');
      continue;
    }
    if (!header) {
      header = parseHeader(line);
      headerLine = line;
      layout.assets = header.assets?.length ?? 0;
      for (const [id, name] of header.assets ?? []) listed.set(id, name);
      continue;
    }
    if (modelIndex < layout.assets) {
      const [id, name, size] = header.assets![modelIndex];
      // Checked by position, not with a regular expression: model lines can be tens of megabytes.
      const head = '{"asset":"',
        mid = '","glb":"',
        tail = '"}';
      const at = head.length + id.length;
      if (!line.startsWith(head) || !line.endsWith(tail) || line.length < at + mid.length + tail.length)
        throw bad(`Model record ${modelIndex + 1} (${name}) is damaged or truncated`);
      if (line.slice(head.length, at) !== id || line.slice(at, at + mid.length) !== mid)
        throw bad(`Model record ${modelIndex + 1} is not ${name}; the file was modified`);
      const text = line.slice(at + mid.length, line.length - tail.length);
      if (text.length % 4 || decodedSize(text) !== size)
        throw bad(`Model ${name} is ${text.length % 4 ? 'damaged' : decodedSize(text) + ' bytes'}; the header says ${size}`);
      try {
        await verifyAsset(decodeAsset(text, id), id);
      } catch (e) {
        throw bad(`Model ${name}: ${(e as Error).message}`);
      }
      assetBytes += size;
      modelIndex++;
      if (visitAsset) await visitAsset(id, text);
      opts.onProgress?.({ phase, done: modelIndex, total: total() });
      await yieldNow();
      continue;
    }
    const rec = parseJson(line, `record after tile ${index}`) as {
      rev?: unknown;
      tile?: StudioTile;
      end?: unknown;
      digest?: unknown;
    };
    if (!rec || typeof rec !== 'object') throw bad('Invalid record after tile ' + index);
    if ('end' in rec) {
      if (!Number.isSafeInteger(rec.end) || typeof rec.digest !== 'string') throw bad('Invalid end marker');
      end = rec as { end: number; digest: string };
      continue;
    }
    if (index >= header.tiles.length) throw bad('The file has more tiles than its header lists');
    const [x, z, rev, size, count] = header.tiles[index];
    const key = tileKey(x, z);
    if (rec.rev !== rev) throw bad(`Tile record ${index + 1} is not tile ${key}; the file was modified`);
    const tile = rec.tile;
    if (!tile || typeof tile !== 'object' || tile.x !== x || tile.z !== z)
      throw bad(`Tile record ${index + 1} is not tile ${key}`);
    let text: string;
    try {
      text = encodeTile(tile);
    } catch (e) {
      throw bad(`Tile ${key}: ${(e as Error).message}`);
    }
    if (text.length !== size) throw bad(`Tile ${key} is ${text.length} bytes; the header says ${size}`);
    if (contentHash(text) !== rev) throw bad(`Tile ${key} is damaged: its checksum does not match`);
    if (tile.nodes.length !== count)
      throw bad(`Tile ${key} has ${tile.nodes.length} objects; the header says ${count}`);
    for (const n of tile.nodes) {
      if (n.model !== undefined && !listed.has(n.model))
        throw bad(`Object ${n.id} in tile ${key} uses a model the file does not contain`);
      if (ids.has(n.id)) throw bad(`Object ID ${n.id} appears more than once (again in tile ${key})`);
      ids.add(n.id);
    }
    const models = nodeAssets(tile.nodes);
    for (const id of models) used.add(id);
    if (models.length) tileAssets.set(key, models);
    borders.set(key, edges(tile));
    revs.push(rev);
    objects += count;
    bytes += size;
    index++;
    if (visit) await visit(key, rev, text);
    opts.onProgress?.({ phase, done: modelIndex + index, total: total() });
    if (index % 16 === 0) await yieldNow();
  }
  if (!header) throw bad('The file is empty');
  if (modelIndex < layout.assets)
    throw bad(`The file is incomplete: ${modelIndex} of ${layout.assets} models. Export it again.`);
  for (const [id, name] of listed) if (!used.has(id)) throw bad(`Model ${name} is listed but no object uses it`);
  if (!end)
    throw bad(`The file is incomplete: ${index} of ${header.tiles.length} tiles and no end marker. Export it again.`);
  if (index !== header.tiles.length || end.end !== index)
    throw bad(`The file has ${index} tiles; its header lists ${header.tiles.length}`);
  const digest = digestOf(headerLine, revs);
  if (end.digest !== digest) throw bad('The world header was modified after export');
  for (const [key, b] of borders) {
    const [x, z] = key.split(',').map(Number);
    const east = borders.get(tileKey(x + 1, z)),
      south = borders.get(tileKey(x, z + 1));
    if (east && east.west !== b.east)
      throw bad(`Terrain does not meet at the border of tiles ${key} and ${x + 1},${z}`);
    if (south && south.north !== b.south)
      throw bad(`Terrain does not meet at the border of tiles ${key} and ${x},${z + 1}`);
  }
  return {
    header,
    name: header.world.name,
    tiles: index,
    objects,
    bytes,
    assets: modelIndex,
    assetBytes,
    tileAssets,
    digest,
    ms: performance.now() - t0,
  };
}

// ---- import ------------------------------------------------------------------------------
export interface ImportReport {
  manifest: WorldManifest;
  tiles: number;
  objects: number;
  bytes: number;
  assets: number;
  assetBytes: number;
  checkMs: number;
  writeMs: number;
  ms: number;
}
/**
 * Import an archive into an empty store as a new world. The whole file is validated first
 * (`inspectArchive`) and nothing is written unless it passes. Tiles are then written under their
 * content keys and the manifest last, with a compare-and-set that requires the slot to still be
 * empty. Until that commit the slot has no manifest and is not a world; a failed, cancelled or
 * interrupted import deletes what it wrote, or leaves keys that `openWorld` never reads and the
 * editor sweeps. Existing worlds live in other slots and are never touched.
 */
export async function importWorld(
  blob: Blob,
  store: WorldStore,
  opts: ArchiveOptions & { name?: string; checked?: ArchiveSummary; batch?: number } = {},
): Promise<ImportReport> {
  const t0 = performance.now();
  const checked = opts.checked ?? (await scan(blob, 'check', opts));
  const checkMs = performance.now() - t0;
  return withExclusive(store, async () => {
    const w0 = performance.now();
    if ((await store.keys('')).length) throw Error('Import needs an empty world slot');
    try {
      let batch: [string, string][] = [];
      const flush = async () => {
        if (!batch.length) return;
        const b = batch;
        batch = [];
        if (store.putAll) await store.putAll(b);
        else for (const [k, v] of b) await store.put(k, v);
      };
      // Pass two re-verifies every tile as it is written, in case the file changed in between.
      const again = await scan(
        blob,
        'write',
        opts,
        async (key, rev, text) => {
          batch.push([blobKey(key, rev), text]);
          if (batch.length >= (opts.batch ?? 32)) await flush();
        },
        // One model per write: models can be large and need not share a transaction.
        async (id, text) => {
          await flush();
          batch.push([assetKey(id), text]);
          await flush();
        },
      );
      await flush();
      if (again.digest !== checked.digest) throw bad('The file changed during import');
      const h = checked.header.world;
      const manifest: WorldManifest = validateManifest({
        format: WORLD_FORMAT,
        id: newWorldId(),
        name: (opts.name ?? h.name).slice(0, ARCHIVE_LIMITS.nameLength),
        generation: Math.max(1, h.generation),
        spawn: [h.spawn[0], h.spawn[1]],
        tiles: checked.header.tiles.map(([x, z, rev, bytes, nodes]) => {
          const assets = checked.tileAssets.get(tileKey(x, z));
          return { x, z, rev, bytes, nodes, ...(assets ? { assets } : {}) };
        }),
        ...(checked.header.assets
          ? { assets: checked.header.assets.map(([id, name, bytes]) => ({ id, name, bytes })) }
          : {}),
        savedAt: new Date().toISOString(),
        origin: {
          ...(h.id ? { id: h.id } : {}),
          name: h.name,
          generation: h.generation,
          exported: checked.header.exported,
          engine: checked.header.engine,
        },
      });
      aborted(opts.signal);
      const result = await commitManifest(store, JSON.stringify(manifest), null);
      if (result !== true) throw Error('Another tab wrote to this world slot during import');
      const writeMs = performance.now() - w0;
      return {
        manifest,
        tiles: checked.tiles,
        objects: checked.objects,
        bytes: checked.bytes,
        assets: checked.assets,
        assetBytes: checked.assetBytes,
        checkMs,
        writeMs,
        ms: performance.now() - t0,
      };
    } catch (e) {
      // The slot was empty and is ours alone: remove everything this import wrote.
      try {
        if ((await store.get('manifest')) === undefined) for (const k of await store.keys('')) await store.delete(k);
      } catch {
        // Storage is failing; the leftovers have no manifest and are swept later.
      }
      throw e;
    }
  });
}

/** Copy a snapshot (for example a document with conflicting edits, or a rescue stash) into an
 * empty store as a new world, through the same validation as a file import. */
export async function copyWorld(
  from: WorldStore,
  snap: WorldSnapshot,
  to: WorldStore,
  opts: ArchiveOptions & { name?: string } = {},
) {
  const exported = await exportWorld(from, snap, { ...opts, compress: false });
  return importWorld(exported.blob, to, opts);
}
