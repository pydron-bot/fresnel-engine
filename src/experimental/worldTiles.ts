import { formatVersion, refuseNewer } from './formatVersion';
import {
  count,
  flatPatch,
  groundAt,
  segments,
  span,
  stride,
  validateLandscape,
  type Brush,
  type Landscape,
} from './landscape';
import { encodeScene, type SceneDocument, type SceneNode } from './scene';
import {
  ASSET_LIMITS,
  AssetError,
  assetKey,
  decodeAsset,
  decodedSize,
  encodeAsset,
  nodeAssets,
  verifyAsset,
  validateAssetEntry,
  validateAssetList,
  type AssetEntry,
} from './worldAssets';

/**
 * Multi-tile Studio worlds. Each tile is one 40 m Landscape patch (the same layout as a
 * single-scene project) plus the object subtrees whose root sits inside the tile.
 *
 * Tile (tx, tz) is centered at (tx * 40, tz * 40), so tile 0,0 covers the legacy patch.
 * Edge vertices exist in two tiles and corner vertices in four. Every edit addresses the
 * global vertex lattice and writes all copies, which keeps borders identical.
 */
export const WORLD_FORMAT = 'fresnel-world-v1';
export const tileSize = span;
const step = span / segments;
export type TileKey = string;
export const tileKey = (x: number, z: number): TileKey => x + ',' + z;
export function parseTileKey(key: TileKey): [number, number] {
  const m = /^(-?\d+),(-?\d+)$/.exec(key);
  if (!m) throw Error('Invalid tile key ' + key);
  return [Number(m[1]), Number(m[2])];
}
/** Tile containing a world position. Points on a border belong to the tile on their positive side. */
export function tileAt(x: number, z: number): [number, number] {
  return [Math.floor(x / tileSize + 0.5), Math.floor(z / tileSize + 0.5)];
}

export interface StudioTile {
  /** Preserve classic scene scores through tile 0,0 import and export. */
  music?: SceneDocument['music'];
  x: number;
  z: number;
  terrain: Landscape;
  /** Roots (parent null) use world coordinates and must lie inside this tile. */
  nodes: SceneNode[];
}
export interface TileEntry {
  x: number;
  z: number;
  /** Content hash of the encoded tile. Also part of its storage key. */
  rev: string;
  bytes: number;
  nodes: number;
  /** Model IDs the tile's objects use. Omitted when none, as in worlds saved before models. */
  assets?: string[];
}
export interface WorldManifest {
  format: typeof WORLD_FORMAT;
  /** Random per world. With the generation it identifies a committed state, so a world that was
   * reset or replaced never matches a stale tab that happens to share its generation number. */
  id?: string;
  name: string;
  generation: number;
  spawn: [number, number];
  tiles: TileEntry[];
  /** Every model a committed tile uses, stored once under `asset:<id>`. Omitted when none. */
  assets?: AssetEntry[];
  /** When this generation was written (ISO time). */
  savedAt?: string;
  /** Where an imported or copied world came from. Informational. */
  origin?: { id?: string; name: string; generation: number; exported: string; engine: string };
}

/** 53-bit FNV-style content hash. Two independent 32-bit lanes keep accidental collisions remote. */
export function contentHash(text: string) {
  let a = 2166136261,
    b = 0x9747b28c;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b ^ c, 0x5bd1e995);
    b ^= b >>> 15;
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36) + text.length.toString(36);
}

const inTile = (t: { x: number; z: number }, x: number, z: number) => {
  const [tx, tz] = tileAt(x, z);
  return tx === t.x && tz === t.z;
};
export function validateTile(t: StudioTile) {
  if (!t || !Number.isSafeInteger(t.x) || !Number.isSafeInteger(t.z) || Math.abs(t.x) > 1e5 || Math.abs(t.z) > 1e5)
    throw Error('Invalid tile coordinates');
  validateLandscape(t.terrain);
  if (!Array.isArray(t.nodes)) throw Error('Invalid tile nodes');
  encodeScene({ version: 1, nodes: t.nodes, music: t.music });
  for (const n of t.nodes)
    if (n.parent === null && !inTile(t, n.position[0], n.position[2]))
      throw Error(`Object ${n.id} lies outside tile ${tileKey(t.x, t.z)}`);
}
export function encodeTile(t: StudioTile) {
  validateTile(t);
  return JSON.stringify({ x: t.x, z: t.z, terrain: t.terrain, nodes: t.nodes, music: t.music });
}
export function decodeTile(text: string): StudioTile {
  const t = JSON.parse(text) as StudioTile;
  validateTile(t);
  return t;
}
export function emptyTile(x: number, z: number): StudioTile {
  return { x, z, terrain: flatPatch(), nodes: [] };
}

/** Before anything in storage is touched: a world, or an unfinished save, of a newer format stays exactly as it is. */
function refuseNewerWorld(...texts: (string | undefined)[]) {
  for (const text of texts) {
    let format: unknown;
    try {
      format = (JSON.parse(text ?? 'null') as WorldManifest | null)?.format;
    } catch {
      continue; // Damaged, not newer: the caller deals with it.
    }
    refuseNewer('world', formatVersion(format, 'fresnel-world'), 1);
  }
}
export function validateManifest(m: WorldManifest) {
  refuseNewer('world', formatVersion(m?.format, 'fresnel-world'), 1);
  if (!m || m.format !== WORLD_FORMAT) throw Error('Unsupported world');
  if (typeof m.name !== 'string' || !Number.isSafeInteger(m.generation) || m.generation < 0)
    throw Error('Invalid world header');
  if (m.id !== undefined && (typeof m.id !== 'string' || !m.id)) throw Error('Invalid world id');
  if (!Array.isArray(m.spawn) || m.spawn.length !== 2 || !m.spawn.every(Number.isFinite)) throw Error('Invalid spawn');
  if (!Array.isArray(m.tiles) || !m.tiles.length) throw Error('A world needs at least one tile');
  const seen = new Set<string>();
  const models = new Set((m.assets === undefined ? [] : validateAssetList(m.assets)).map((a) => a.id));
  for (const e of m.tiles) {
    const k = tileKey(e.x, e.z);
    if (!Number.isSafeInteger(e.x) || !Number.isSafeInteger(e.z) || typeof e.rev !== 'string' || seen.has(k))
      throw Error('Invalid tile entry ' + k);
    if (e.assets !== undefined && (!Array.isArray(e.assets) || e.assets.some((id) => !models.has(id))))
      throw Error('Tile ' + k + ' uses a model the world does not list');
    seen.add(k);
  }
  return m;
}
/** Fill in the world's model list from the models its tiles use. A world without models keeps
 * exactly the manifest layout it had before models existed. */
function listAssets(m: WorldManifest, info: (id: string) => AssetEntry | undefined) {
  const used = new Set<string>();
  for (const e of m.tiles) {
    if (e.assets && !e.assets.length) delete e.assets;
    for (const id of e.assets ?? []) used.add(id);
  }
  const list = [...used].sort().map((id) => {
    const a = info(id);
    if (!a) throw new AssetError('Unknown model ' + id, id);
    return { id: a.id, name: a.name, bytes: a.bytes };
  });
  if (list.length) m.assets = validateAssetList(list);
  else delete m.assets;
  return m;
}
function setTileAssets(e: TileEntry, nodes: readonly SceneNode[]) {
  const ids = nodeAssets(nodes);
  if (ids.length) e.assets = ids;
  else delete e.assets;
}

/** Height at a world position from whichever tile owns it, or undefined outside the loaded set. */
export function worldGround(tiles: (key: TileKey) => StudioTile | undefined, x: number, z: number) {
  const [tx, tz] = tileAt(x, z);
  const t = tiles(tileKey(tx, tz));
  return t ? groundAt(t.terrain, x - tx * tileSize, z - tz * tileSize) : undefined;
}

/** Copies of global vertex (gx, gz): one tile inside, two on an edge, four at a corner. */
function copies(gx: number, gz: number) {
  const out: { tx: number; tz: number; i: number }[] = [];
  // gx = tx * segments + col - segments / 2 with col in 0..segments.
  const half = segments / 2;
  const xs = tilesFor(gx + half),
    zs = tilesFor(gz + half);
  for (const [tx, col] of xs) for (const [tz, row] of zs) out.push({ tx, tz, i: row * stride + col });
  return out;
}
function tilesFor(g: number): [number, number][] {
  const t = Math.floor(g / segments),
    c = g - t * segments;
  return c === 0
    ? [
        [t, 0],
        [t - 1, segments],
      ]
    : [[t, c]];
}
/** Copy shared border vertices from existing neighbors so a new tile starts seamless. */
function inheritBorders(tile: StudioTile, get: (key: TileKey) => StudioTile | undefined) {
  for (let row = 0; row <= segments; row++)
    for (let col = 0; col <= segments; col++) {
      if (row > 0 && row < segments && col > 0 && col < segments) continue;
      const gx = tile.x * segments + col - segments / 2,
        gz = tile.z * segments + row - segments / 2;
      for (const c of copies(gx, gz)) {
        const other = c.tx === tile.x && c.tz === tile.z ? undefined : get(tileKey(c.tx, c.tz));
        if (!other) continue;
        tile.terrain.heights[row * stride + col] = other.terrain.heights[c.i];
        tile.terrain.paint[row * stride + col] = other.terrain.paint[c.i];
      }
    }
}
/** Default ground tint for unpainted vertices. Depends on height only, so shared vertices match. */
export function groundTint(height: number, paint: number): [number, number, number] {
  if (paint >= 0) return [((paint >> 16) & 255) / 255, ((paint >> 8) & 255) / 255, (paint & 255) / 255];
  const k = Math.max(0, Math.min(1, (height + 2) / 8));
  return [0.27 + 0.25 * k, 0.42 + 0.12 * k, 0.24 + 0.2 * k];
}

/** Per-vertex normals from global central differences. Missing neighbors fall back to one-sided
 * differences, so a border vertex can change once its neighbor arrives. */
export function tileNormals(tile: StudioTile, neighbor: (key: TileKey) => StudioTile | undefined, out?: Float32Array) {
  const n = out ?? new Float32Array(count * 3);
  const h = tile.terrain.heights;
  const sample = (col: number, row: number) => {
    if (col >= 0 && col <= segments && row >= 0 && row <= segments) return h[row * stride + col];
    const ox = col < 0 ? -1 : col > segments ? 1 : 0,
      oz = row < 0 ? -1 : row > segments ? 1 : 0;
    const other = neighbor(tileKey(tile.x + ox, tile.z + oz));
    if (!other) return undefined;
    return other.terrain.heights[(row - oz * segments) * stride + (col - ox * segments)];
  };
  for (let row = 0; row <= segments; row++)
    for (let col = 0; col <= segments; col++) {
      const c = h[row * stride + col];
      const l = sample(col - 1, row),
        r = sample(col + 1, row),
        u = sample(col, row - 1),
        d = sample(col, row + 1);
      const dx = ((r ?? c) - (l ?? c)) / (step * ((l === undefined ? 0 : 1) + (r === undefined ? 0 : 1)));
      const dz = ((d ?? c) - (u ?? c)) / (step * ((u === undefined ? 0 : 1) + (d === undefined ? 0 : 1)));
      const len = Math.hypot(dx, 1, dz),
        i = (row * stride + col) * 3;
      n[i] = -dx / len;
      n[i + 1] = 1 / len;
      n[i + 2] = -dz / len;
    }
  return n;
}

export type WorldEdit =
  | {
      kind: 'stamp';
      mode: Brush;
      x: number;
      z: number;
      radius: number;
      target: number;
    }
  | { kind: 'place'; node: SceneNode }
  | { kind: 'move'; id: string; x: number; y: number; z: number }
  | { kind: 'remove'; id: string }
  | { kind: 'addTile'; x: number; z: number }
  | { kind: 'spawn'; x: number; z: number };

/** Tiles in memory plus the change journal used for undo and dirty tracking. Encoded strings
 * are the source of truth for history. Live tiles are mutated in place between snapshots. */
export class WorldDocument {
  readonly tiles = new Map<TileKey, StudioTile>();
  /** Where each object root lives, for loaded tiles. */
  private readonly owner = new Map<string, TileKey>();
  private past: Change[] = [];
  private future: Change[] = [];
  private open?: Map<TileKey, string | null>;
  private recent = new Set<TileKey>();
  private openSpawn: [number, number] = [0, 0];
  /** Keys edited, undone or redone since their last save. Only these can be dirty. */
  private touched = new Set<TileKey>();
  /** Encoded content of loaded tiles at the last save, by key. Null means absent when saved. */
  private saved = new Map<TileKey, string | null>();
  private revision = 0;
  /** Every model this document has known, committed or imported since it opened. Never shrinks,
   * so undo can bring back an object whose model the last save no longer listed. */
  private readonly models = new Map<string, AssetEntry>();
  /** Base64 data of models imported since the last save that the store may not hold yet. */
  readonly pendingAssets = new Map<string, string>();
  constructor(public manifest: WorldManifest) {
    validateManifest(manifest);
    this.savedHeader = header(manifest);
    for (const a of manifest.assets ?? []) this.models.set(a.id, { ...a });
  }
  /** Make a model available to objects in this world. Pass its base64 `data` when the store may
   * not have it yet; saveWorld then writes it before the commit. Not an undoable edit: a model
   * no object uses is simply left out of the next save. */
  addAsset(entry: AssetEntry, data?: string) {
    validateAssetEntry(entry);
    if (data !== undefined && decodedSize(data) !== entry.bytes) throw new AssetError('Model size mismatch', entry.id);
    if (!this.models.has(entry.id)) this.models.set(entry.id, { id: entry.id, name: entry.name, bytes: entry.bytes });
    if (data !== undefined && !this.manifest.assets?.some((a) => a.id === entry.id))
      this.pendingAssets.set(entry.id, data);
    return { ...this.models.get(entry.id)! };
  }
  asset(id: string) {
    const a = this.models.get(id);
    return a && { ...a };
  }
  /** Models known to this document, by name. */
  assetList() {
    return [...this.models.values()]
      .map((a) => ({ ...a }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }
  /** Models a tile uses: from memory when it is loaded, else from the committed manifest. */
  tileAssets(key: TileKey) {
    const t = this.tiles.get(key);
    if (t) return nodeAssets(t.nodes);
    return [...(this.manifest.tiles.find((e) => tileKey(e.x, e.z) === key)?.assets ?? [])];
  }
  get version() {
    return this.revision;
  }
  get keys() {
    return this.manifest.tiles.map((t) => tileKey(t.x, t.z));
  }
  exists(key: TileKey) {
    return this.manifest.tiles.some((t) => tileKey(t.x, t.z) === key);
  }
  loaded(key: TileKey) {
    return this.tiles.get(key);
  }
  /** Install a tile read from storage, or with null a new tile that has never been saved.
   * Replaces nothing that is already loaded. */
  attach(tile: StudioTile, savedText: string | null = encodeTile(tile)) {
    const key = tileKey(tile.x, tile.z);
    if (this.tiles.has(key)) return this.tiles.get(key)!;
    for (const n of tile.nodes)
      if (n.parent === null) {
        const other = this.owner.get(n.id);
        if (other && other !== key) throw Error(`Duplicate object ID ${n.id} in ${other} and ${key}`);
        this.owner.set(n.id, key);
      }
    this.tiles.set(key, tile);
    if (savedText === null) this.touched.add(key);
    else this.saved.set(key, savedText);
    return tile;
  }
  /** Unload a clean tile. Dirty tiles stay pinned until saved. */
  detach(key: TileKey) {
    if (this.open?.has(key)) return false;
    const t0 = this.tiles.get(key);
    if (t0 && this.touched.has(key) && this.saved.get(key) !== encodeTile(t0)) return false;
    this.touched.delete(key);
    const t = this.tiles.get(key);
    if (!t) return true;
    for (const n of t.nodes) if (n.parent === null && this.owner.get(n.id) === key) this.owner.delete(n.id);
    this.tiles.delete(key);
    this.saved.delete(key);
    return true;
  }
  ownerOf(id: string) {
    return this.owner.get(id);
  }
  node(id: string) {
    const k = this.owner.get(id);
    return k ? this.tiles.get(k)!.nodes.find((n) => n.id === id) : undefined;
  }
  /** Keys a stamp would touch. Callers load these first; missing existing tiles block the edit. */
  stampKeys(x: number, z: number, radius: number) {
    const keys = new Set<TileKey>();
    const [a, b] = tileAt(x - radius - step, z - radius - step),
      [c, d] = tileAt(x + radius + step, z + radius + step);
    for (let tx = a; tx <= c; tx++)
      for (let tz = b; tz <= d; tz++) if (this.exists(tileKey(tx, tz))) keys.add(tileKey(tx, tz));
    return [...keys];
  }
  missing(keys: TileKey[]) {
    return keys.filter((k) => this.exists(k) && !this.tiles.has(k));
  }
  private touch(key: TileKey) {
    if (!this.open) throw Error('Edits must run inside transact()');
    this.touched.add(key);
    this.recent.add(key);
    if (!this.open.has(key)) {
      const t = this.tiles.get(key);
      this.open.set(key, t ? encodeTile(t) : null);
    }
  }
  /** Group any number of edits into one undo step. Returns the keys that actually changed. */
  transact(fn: () => void): TileKey[] {
    if (this.open) {
      // Nested inside an open stroke: report what this call touched, commit later.
      const outer = this.recent;
      this.recent = new Set();
      try {
        fn();
        return [...this.recent];
      } finally {
        for (const k of this.recent) outer.add(k);
        this.recent = outer;
      }
    }
    this.begin();
    try {
      fn();
    } catch (error) {
      this.rollback();
      throw error;
    }
    return this.commit();
  }
  get inTransaction() {
    return !!this.open;
  }
  /** Open a long edit such as a brush stroke. Every apply() until commit() is one undo step. */
  begin() {
    if (this.open) throw Error('An edit is already open');
    this.open = new Map();
    this.recent = new Set();
    this.openSpawn = [...this.manifest.spawn];
  }
  /** Discard an open edit, restoring each touched tile. Returns the restored keys. */
  rollback(): TileKey[] {
    const open = this.open;
    if (!open) return [];
    this.open = undefined;
    for (const [key, before] of open) this.install(key, before);
    this.manifest.spawn = this.openSpawn;
    return [...open.keys()];
  }
  commit(): TileKey[] {
    const open = this.open;
    if (!open) return [];
    this.open = undefined;
    const changes: Change = { tiles: new Map(), spawn: [this.openSpawn, [...this.manifest.spawn]] };
    for (const [key, before] of open) {
      const t = this.tiles.get(key);
      const after = t ? encodeTile(t) : null;
      if (after !== before) changes.tiles.set(key, [before, after]);
    }
    const spawnChanged = changes.spawn[0].some((v, i) => v !== changes.spawn[1][i]);
    if (!changes.tiles.size && !spawnChanged) return [];
    this.past.push(changes);
    if (this.past.length > 100) this.past.shift();
    this.future = [];
    this.revision++;
    return [...changes.tiles.keys()];
  }
  apply(edit: WorldEdit): TileKey[] {
    return this.transact(() => this.run(edit));
  }
  private run(e: WorldEdit) {
    if (e.kind === 'stamp') return this.stamp(e.mode, e.x, e.z, e.radius, e.target);
    if (e.kind === 'place') return this.place(e.node);
    if (e.kind === 'move') return this.move(e.id, e.x, e.y, e.z);
    if (e.kind === 'remove') return this.remove(e.id);
    if (e.kind === 'addTile') return this.addTile(e.x, e.z);
    if (![e.x, e.z].every(Number.isFinite) || !this.exists(tileKey(...tileAt(e.x, e.z))))
      throw Error('Spawn must lie on a tile');
    this.manifest.spawn = [e.x, e.z];
  }
  addTile(x: number, z: number) {
    const key = tileKey(x, z);
    if (this.exists(key)) throw Error('Tile exists');
    const around: TileKey[] = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (i || j) around.push(tileKey(x + i, z + j));
    const missing = this.missing(around);
    if (missing.length) throw Error('Load tiles first: ' + missing.join(' '));
    this.touch(key);
    const tile = emptyTile(x, z);
    inheritBorders(tile, (k) => this.tiles.get(k));
    this.tiles.set(key, tile);
    this.manifest.tiles.push({ x, z, rev: '', bytes: 0, nodes: 0 });
  }
  /** Same falloff as the single-patch brush, evaluated once per global vertex. */
  stamp(mode: Brush, x: number, z: number, radius: number, target: number) {
    if (![x, z, radius, target].every(Number.isFinite) || radius < 0.5 || radius > 8) throw Error('Invalid brush');
    const keys = this.stampKeys(x, z, radius);
    const missing = this.missing(keys);
    if (missing.length) throw Error('Load tiles first: ' + missing.join(' '));
    const half = segments / 2;
    const read = (gx: number, gz: number) => {
      for (const c of copies(gx, gz)) {
        const t = this.tiles.get(tileKey(c.tx, c.tz));
        if (t) return t.terrain.heights[c.i];
      }
      return undefined;
    };
    const g0x = Math.ceil((x - radius + span / 2) / step) - half,
      g1x = Math.floor((x + radius + span / 2) / step) - half,
      g0z = Math.ceil((z - radius + span / 2) / step) - half,
      g1z = Math.floor((z + radius + span / 2) / step) - half;
    const writes: [number, number, number][] = [];
    for (let gz = g0z; gz <= g1z; gz++)
      for (let gx = g0x; gx <= g1x; gx++) {
        const d = Math.hypot(gx * step - x, gz * step - z);
        if (d > radius) continue;
        const v = read(gx, gz);
        if (v === undefined) continue;
        if (mode === 'paint') {
          writes.push([gx, gz, target]);
          continue;
        }
        const blend = 0.5 + 0.5 * Math.cos((Math.PI * d) / radius);
        let delta: number;
        if (mode === 'smooth') {
          const around = [read(gx - 1, gz), read(gx + 1, gz), read(gx, gz - 1), read(gx, gz + 1)].map((n) => n ?? v);
          delta = (around[0] + around[1] + around[2] + around[3]) / 4 - v;
        } else delta = mode === 'flatten' ? target - v : mode === 'raise' ? 0.3 : -0.3;
        writes.push([gx, gz, Math.max(-12, Math.min(12, Math.round((v + delta * blend) * 1000) / 1000))]);
      }
    // Read everything before writing so smoothing is order independent, then write every copy.
    for (const [gx, gz, value] of writes)
      for (const c of copies(gx, gz)) {
        const key = tileKey(c.tx, c.tz);
        const t = this.tiles.get(key);
        if (!t) continue;
        const arr = mode === 'paint' ? t.terrain.paint : t.terrain.heights;
        if (arr[c.i] === value) continue;
        this.touch(key);
        arr[c.i] = value;
      }
  }
  private subtree(tile: StudioTile, id: string) {
    const ids = new Set([id]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const n of tile.nodes)
        if (n.parent !== null && ids.has(n.parent) && !ids.has(n.id)) (ids.add(n.id), (grew = true));
    }
    return ids;
  }
  /** Add a root (with optional descendants via place on the same tile). IDs are global. */
  place(node: SceneNode, children: SceneNode[] = []) {
    if (node.parent !== null) throw Error('Place roots only');
    if (this.owner.has(node.id)) throw Error('Duplicate object ID ' + node.id);
    const key = tileKey(...tileAt(node.position[0], node.position[2]));
    const tile = this.tiles.get(key);
    if (!tile) throw Error(this.exists(key) ? 'Load tile ' + key + ' first' : 'No tile at ' + key);
    for (const n of [node, ...children])
      if (n.model !== undefined && !this.models.has(n.model)) throw new AssetError('Import the model first', n.model);
    this.touch(key);
    tile.nodes.push(node, ...children);
    this.owner.set(node.id, key);
  }
  /** Move a root and its subtree. Crossing a border transfers the subtree with the same IDs. */
  move(id: string, x: number, y: number, z: number) {
    if (![x, y, z].every(Number.isFinite)) throw Error('Invalid position');
    const from = this.owner.get(id);
    if (!from) throw Error('Unknown object ' + id);
    const to = tileKey(...tileAt(x, z));
    const src = this.tiles.get(from)!,
      dst = this.tiles.get(to);
    if (!dst) throw Error(this.exists(to) ? 'Load tile ' + to + ' first' : 'No tile at ' + to);
    this.touch(from);
    const root = src.nodes.find((n) => n.id === id)!;
    root.position = [x, y, z];
    if (from === to) return;
    this.touch(to);
    const ids = this.subtree(src, id);
    const moving = src.nodes.filter((n) => ids.has(n.id));
    src.nodes = src.nodes.filter((n) => !ids.has(n.id));
    dst.nodes.push(...moving);
    this.owner.set(id, to);
  }
  remove(id: string) {
    const from = this.owner.get(id);
    if (!from) throw Error('Unknown object ' + id);
    this.touch(from);
    const src = this.tiles.get(from)!;
    const ids = this.subtree(src, id);
    src.nodes = src.nodes.filter((n) => !ids.has(n.id));
    this.owner.delete(id);
  }
  /** Replace a loaded tile from an encoded snapshot, keeping the ownership index in step. */
  private install(key: TileKey, text: string | null) {
    this.touched.add(key);
    const old = this.tiles.get(key);
    if (old) for (const n of old.nodes) if (n.parent === null && this.owner.get(n.id) === key) this.owner.delete(n.id);
    if (text === null) {
      this.tiles.delete(key);
      this.manifest.tiles = this.manifest.tiles.filter((t) => tileKey(t.x, t.z) !== key);
      return;
    }
    const tile = decodeTile(text);
    this.tiles.set(key, tile);
    if (!this.exists(key))
      this.manifest.tiles.push({
        x: tile.x,
        z: tile.z,
        rev: '',
        bytes: 0,
        nodes: 0,
      });
    for (const n of tile.nodes) if (n.parent === null) this.owner.set(n.id, key);
  }
  private swap(from: Change[], to: Change[], side: 0 | 1) {
    if (this.open) throw Error('Finish the current edit first');
    const change = from.pop();
    if (!change) return [];
    // Install removals first so an object moving between tiles never has two owners.
    const order = [...change.tiles].sort(([, a], [, b]) => Number(a[side] !== null) - Number(b[side] !== null));
    for (const [key, pair] of order) this.install(key, pair[side]);
    this.manifest.spawn = [...change.spawn[side]];
    to.push(change);
    this.revision++;
    return [...change.tiles.keys()];
  }
  get canUndo() {
    return this.past.length > 0;
  }
  get canRedo() {
    return this.future.length > 0;
  }
  undo() {
    return this.swap(this.past, this.future, 0);
  }
  redo() {
    return this.swap(this.future, this.past, 1);
  }
  /** Loaded tiles whose content differs from storage. Unsaved new tiles count as dirty. */
  dirtyKeys() {
    const out: TileKey[] = [];
    for (const key of this.touched) {
      const t = this.tiles.get(key);
      if (t && this.saved.get(key) !== encodeTile(t)) out.push(key);
    }
    return out;
  }
  /**
   * The world as of the last completed edit (an open stroke is left out), taken synchronously so
   * edits made after an export or a copy has started never leak into it. `texts` holds every
   * loaded tile; unloaded tiles are named by their committed revision in `manifest`.
   */
  snapshot(): WorldSnapshot {
    const manifest = structuredClone(this.manifest);
    const open = this.open;
    if (open) {
      manifest.spawn = [...this.openSpawn];
      const created = new Set([...open].filter(([, before]) => before === null).map(([k]) => k));
      manifest.tiles = manifest.tiles.filter((t) => !created.has(tileKey(t.x, t.z)));
    }
    const texts = new Map<TileKey, string>();
    const dirty: TileKey[] = [];
    const entries = new Map(manifest.tiles.map((e) => [tileKey(e.x, e.z), e]));
    for (const [key, tile] of this.tiles) {
      const e = entries.get(key);
      if (!e) continue;
      const before = open?.get(key);
      const saved = this.saved.get(key);
      const text: string =
        typeof before === 'string'
          ? before
          : !this.touched.has(key) && typeof saved === 'string'
            ? saved
            : encodeTile(tile);
      texts.set(key, text);
      if (text !== saved) dirty.push(key);
      e.rev = contentHash(text);
      e.bytes = text.length;
      const nodes = typeof before === 'string' ? (JSON.parse(text) as StudioTile).nodes : tile.nodes;
      e.nodes = nodes.length;
      setTileAssets(e, nodes);
    }
    listAssets(manifest, (id) => this.models.get(id));
    const assetTexts = new Map<string, string>();
    for (const a of manifest.assets ?? []) {
      const text = this.pendingAssets.get(a.id);
      if (text !== undefined) assetTexts.set(a.id, text);
    }
    return { manifest, texts, dirty, assetTexts };
  }
  /** True when the spawn or the tile set differs from the committed manifest. */
  get headerDirty() {
    return this.savedHeader !== header(this.manifest);
  }
  private savedHeader: string;
  /** Called by saveWorld after a commit. */
  markSaved(manifest: WorldManifest, texts: Map<TileKey, string>) {
    // Edits made while the save was in flight stay dirty, and tiles added meanwhile stay listed.
    const committed = new Map(manifest.tiles.map((e) => [tileKey(e.x, e.z), e]));
    for (const e of this.manifest.tiles) {
      const c = committed.get(tileKey(e.x, e.z));
      if (!c) continue;
      Object.assign(e, { rev: c.rev, bytes: c.bytes, nodes: c.nodes });
      if (c.assets) e.assets = [...c.assets];
      else delete e.assets;
    }
    if (manifest.assets) this.manifest.assets = structuredClone(manifest.assets);
    else delete this.manifest.assets;
    for (const a of manifest.assets ?? []) this.pendingAssets.delete(a.id);
    this.manifest.generation = manifest.generation;
    for (const [key, text] of texts) {
      this.saved.set(key, text);
      const t = this.tiles.get(key);
      if (!t || encodeTile(t) === text) this.touched.delete(key);
    }
    for (const key of this.touched) if (!this.tiles.has(key)) this.touched.delete(key);
    this.savedHeader = header(manifest);
  }
}
const header = (m: WorldManifest) => JSON.stringify([m.spawn, m.tiles.map((t) => tileKey(t.x, t.z)).sort()]);
export interface WorldSnapshot {
  manifest: WorldManifest;
  /** Encoded tiles that were in memory. Every other tile is read from storage by revision. */
  texts: Map<TileKey, string>;
  /** Keys whose text differs from what was last committed by this document. */
  dirty: TileKey[];
  /** Base64 data of listed models that may not be in storage yet. Others are read from it. */
  assetTexts?: Map<string, string>;
}
interface Change {
  tiles: Map<TileKey, [string | null, string | null]>;
  spawn: [[number, number], [number, number]];
}

/** Minimal key-value persistence. Each call may be atomic on its own; saveWorld never needs
 * multi-key transactions, so IndexedDB, OPFS files or a server all fit. */
export interface WorldStore {
  get(key: string): Promise<string | undefined>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** Atomically drop the pending journal only if it is still this attempt's. */
  clearPending?(text: string): Promise<void>;
  keys(prefix: string): Promise<string[]>;
  /** Optional batch write for tile blobs. Need not be atomic: blobs are invisible until commit. */
  putAll?(entries: [string, string][]): Promise<void>;
  /** Optional batch read, in key order. Export reads unloaded tiles in groups through it. */
  getAll?(keys: string[]): Promise<(string | undefined)[]>;
  /**
   * Atomically replace `manifest` with `text`, but only while the stored manifest is still the
   * state the writer started from: the same world id and generation, or no manifest when
   * `expected` is null. Returns true when written, otherwise the stored state. Without it,
   * saveWorld reads and then writes, which is only race-free inside `exclusive`.
   */
  commitManifest?(text: string, expected: ManifestState | null): Promise<true | ManifestState | null>;
  /** Run `fn` while no other session saves, recovers or imports this world. Must not nest. */
  exclusive?<T>(fn: () => Promise<T>): Promise<T>;
  /** False when `exclusive` only covers this session (e.g. a browser without Web Locks). A
   * recent journal may then belong to a live save elsewhere and is left alone for a while. */
  readonly sharedLock?: boolean;
  /** False while another session has the world open and may still read superseded tiles.
   * Superseded blobs are then kept and collected by a later open. */
  mayCollect?(): Promise<boolean>;
}
/** Identity of a committed world state. */
export interface ManifestState {
  id?: string;
  generation: number;
}
export const manifestState = (m: WorldManifest | undefined): ManifestState | null =>
  m ? { id: m.id, generation: m.generation } : null;
export const sameManifestState = (a: ManifestState | null, b: ManifestState | null) =>
  a === null ? b === null : b !== null && a.generation === b.generation && a.id === b.id;
/** The state a document's next save must replace: none for a world that was never committed. */
export const baseState = (doc: WorldDocument): ManifestState | null =>
  doc.manifest.generation === 0 ? null : manifestState(doc.manifest);
export const newWorldId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);

/** Another session committed this world after the document was opened. Nothing was written. */
export class WorldConflictError extends Error {
  constructor(
    readonly expected: ManifestState | null,
    readonly current: ManifestState | null,
    /** Where it was noticed: before writing, at the atomic commit, or told by another tab. */
    readonly at: 'check' | 'commit' | 'notice' = 'check',
  ) {
    super(
      current
        ? `Another tab saved this world first (generation ${current.generation}, expected ${expected?.generation ?? 'none'})`
        : 'Another tab removed this world',
    );
    this.name = 'WorldConflictError';
  }
}

export class MemoryWorldStore implements WorldStore {
  readonly data = new Map<string, string>();
  writes = 0;
  /** Throw on the nth put from now, simulating a crash or a closed tab mid-save. */
  failAfter?: number;
  /** Other sessions holding the world open. Garbage collection waits until there are none. */
  otherSessions = 0;
  private queue: Promise<unknown> = Promise.resolve();
  async get(key: string) {
    return this.data.get(key);
  }
  async put(key: string, value: string) {
    if (this.failAfter !== undefined && this.failAfter-- <= 0) {
      this.failAfter = undefined;
      throw Error('Simulated interruption');
    }
    this.writes++;
    this.data.set(key, value);
  }
  async delete(key: string) {
    this.data.delete(key);
  }
  async keys(prefix: string) {
    return [...this.data.keys()].filter((k) => k.startsWith(prefix));
  }
  /** Check and write run in one synchronous step, so no other writer can interleave. */
  async commitManifest(text: string, expected: ManifestState | null) {
    const text0 = this.data.get('manifest');
    const current = text0 === undefined ? null : manifestState(JSON.parse(text0) as WorldManifest);
    if (!sameManifestState(current, expected)) return current;
    if (this.failAfter !== undefined && this.failAfter-- <= 0) {
      this.failAfter = undefined;
      throw Error('Simulated interruption');
    }
    this.writes++;
    this.data.set('manifest', text);
    return true as const;
  }
  exclusive<T>(fn: () => Promise<T>) {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => {});
    return run;
  }
  async mayCollect() {
    return this.otherSessions === 0;
  }
}
export const blobKey = (key: TileKey, rev: string) => 'tile:' + key + ':' + rev;
export const blobOf = (e: TileEntry) => blobKey(tileKey(e.x, e.z), e.rev);
/** Run `fn` with exclusive access to one world's storage when the store supports it. */
export const withExclusive = <T>(store: WorldStore, fn: () => Promise<T>) =>
  store.exclusive ? store.exclusive(fn) : fn();
async function clearPending(store: WorldStore, text: string) {
  if (store.clearPending) return store.clearPending(text);
  if ((await store.get('pending')) === text) await store.delete('pending');
}
const mayCollect = async (store: WorldStore) => (store.mayCollect ? store.mayCollect() : true);
/** Compare-and-set of the commit point, through the store's atomic primitive when it has one. */
export async function commitManifest(store: WorldStore, text: string, expected: ManifestState | null) {
  if (store.commitManifest) return store.commitManifest(text, expected);
  const stored = await store.get('manifest');
  const current = stored === undefined ? null : manifestState(JSON.parse(stored) as WorldManifest);
  if (!sameManifestState(current, expected)) return current;
  await store.put('manifest', text);
  return true as const;
}
const pins = new WeakMap<WorldStore, Map<string, number>>();
/** Keep blobs from being collected by saves in this session until the returned release is
 * called, e.g. while an export reads tiles it did not have in memory. */
export function pinBlobs(store: WorldStore, keys: Iterable<string>) {
  let map = pins.get(store);
  if (!map) pins.set(store, (map = new Map()));
  const held = [...keys];
  for (const k of held) map.set(k, (map.get(k) ?? 0) + 1);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    for (const k of held) {
      const n = map!.get(k)! - 1;
      if (n) map!.set(k, n);
      else map!.delete(k);
    }
  };
}
/** Blobs the committed manifest, a rescue stash or a running export still needs. Null when a stash of a newer format
 * is there: what it needs is unknown, so nothing may be collected. */
async function liveBlobs(store: WorldStore, manifest: WorldManifest | undefined) {
  const live = new Set(manifest?.tiles.map(blobOf) ?? []);
  for (const a of manifest?.assets ?? []) live.add(assetKey(a.id));
  for (const k of pins.get(store)?.keys() ?? []) live.add(k);
  for (const key of await store.keys('stash:')) {
    try {
      const stash = JSON.parse((await store.get(key)) ?? 'null') as WorldStash;
      if ((formatVersion(stash.manifest.format, 'fresnel-world') ?? 0) > 1) return null;
      const own = new Set(stash.texts.map(([k]) => k));
      for (const a of stash.manifest.assets ?? []) live.add(assetKey(a.id));
      for (const e of stash.manifest.tiles) if (!own.has(tileKey(e.x, e.z))) live.add(blobOf(e));
    } catch {
      // An unreadable stash protects nothing.
    }
  }
  return live;
}

export interface SaveReport {
  generation: number;
  written: TileKey[];
  bytes: number;
  ms: number;
}
/** A failed save's journal, so a retry recognizes it as its own. */
const attempts = new WeakMap<WorldDocument, { text: string; texts: Map<TileKey, string> }>();
/**
 * Journaled save of changed tiles only:
 *   1. write the next manifest to `pending` (the intent record),
 *   2. write new tile blobs under content-addressed keys (never overwriting live data),
 *   3. write `manifest` (the commit point), only if the stored manifest is still the one this
 *      document was opened from; otherwise throw WorldConflictError and keep every edit,
 *   4. delete `pending` and superseded blobs, unless another session may still read them.
 * An interruption before step 3 leaves the previous manifest intact; openWorld (or the next save
 * from any session) rolls the journal forward when every blob it names exists, otherwise back.
 */
export async function saveWorld(store: WorldStore, doc: WorldDocument): Promise<SaveReport> {
  return withExclusive(store, () => saveLocked(store, doc));
}
/** `replacing` commits over whatever world is stored, in whatever format; the caller clears up what it leaves. */
async function saveLocked(store: WorldStore, doc: WorldDocument, replacing = false): Promise<SaveReport> {
  const t0 = performance.now();
  const attempt = attempts.get(doc);
  attempts.delete(doc);
  // A journal left by a session that died mid-save; our own failed attempt is simply retried.
  // A journal that may still be live elsewhere is left alone: the commit check decides.
  if (!replacing) await recover(store, attempt?.text);
  const storedText = await store.get('manifest');
  const stored = storedText === undefined || replacing ? undefined : validateManifest(JSON.parse(storedText));
  // Another session finished our interrupted save for us.
  if (attempt && stored && storedText === attempt.text) doc.markSaved(stored, attempt.texts);
  const expected =
    replacing && storedText !== undefined ? manifestState(JSON.parse(storedText) as WorldManifest) : baseState(doc);
  if (!replacing && !sameManifestState(manifestState(stored), expected))
    throw new WorldConflictError(expected, manifestState(stored));

  // Snapshot synchronously: edits made from here on stay dirty for the next save.
  const dirty = doc.dirtyKeys();
  const texts = new Map<TileKey, string>();
  for (const key of dirty) texts.set(key, encodeTile(doc.tiles.get(key)!));
  const prev = doc.manifest;
  const next: WorldManifest = structuredClone(prev);
  next.generation = prev.generation + 1;
  next.savedAt = new Date().toISOString();
  const obsolete: string[] = [];
  for (const e of next.tiles) {
    const text = texts.get(tileKey(e.x, e.z));
    if (text === undefined) continue;
    if (e.rev) obsolete.push(blobOf(e));
    e.rev = contentHash(text);
    e.bytes = text.length;
    const nodes = doc.tiles.get(tileKey(e.x, e.z))!.nodes;
    e.nodes = nodes.length;
    setTileAssets(e, nodes);
  }
  if (next.tiles.some((e) => !e.rev)) throw Error('Tile without content');
  listAssets(next, (id) => doc.asset(id));
  const live = new Set(next.tiles.map(blobOf));
  for (const e of stored?.tiles ?? []) if (!live.has(blobOf(e))) obsolete.push(blobOf(e));
  // A model this document knows stays stored, since undo may bring it back. Unused models are
  // collected by a later open.
  const listed = new Set(next.assets?.map((a) => a.id));
  for (const a of stored?.assets ?? []) if (!listed.has(a.id) && !doc.asset(a.id)) obsolete.push(assetKey(a.id));
  // A newly listed model must be in storage before the commit names it.
  const had = new Set(stored?.assets?.map((a) => a.id));
  const wanted = (next.assets ?? []).filter((a) => !had.has(a.id));
  const present = new Set(wanted.length ? await store.keys('asset:') : []);
  const assetBlobs: [string, string][] = [];
  for (const a of wanted) {
    if (present.has(assetKey(a.id))) continue;
    const text = doc.pendingAssets.get(a.id);
    if (text === undefined) throw new AssetError(`Model ${a.name} is missing from storage. Import it again.`, a.id);
    assetBlobs.push([assetKey(a.id), text]);
  }
  const manifestText = JSON.stringify(validateManifest(next));
  attempts.set(doc, { text: manifestText, texts });
  await store.put('pending', manifestText);
  let bytes = manifestText.length * 2;
  const blobs: [string, string][] = [
    ...assetBlobs,
    ...[...texts].map(([key, text]): [string, string] => [blobKey(key, contentHash(text)), text]),
  ];
  for (const [, text] of blobs) bytes += text.length;
  if (store.putAll) await store.putAll(blobs);
  else for (const [k, text] of blobs) await store.put(k, text);
  const result = await commitManifest(store, manifestText, expected);
  if (result !== true) {
    // Lost a race that no lock prevented. Leave the winner's data alone and drop ours.
    attempts.delete(doc);
    await clearPending(store, manifestText);
    if (store.sharedLock === false && !(await mayCollect(store))) throw new WorldConflictError(expected, result, 'commit');
    const keep = await liveBlobs(store, undefined);
    const winner = await store.get('manifest');
    if (winner && keep) {
      const m = JSON.parse(winner) as WorldManifest;
      for (const e of m.tiles) keep.add(blobOf(e));
      // Models are content-addressed: the winner may have written the very same model.
      for (const a of m.assets ?? []) keep.add(assetKey(a.id));
    }
    if (keep) for (const [k] of blobs) if (!keep.has(k)) await store.delete(k);
    throw new WorldConflictError(expected, result, 'commit');
  }
  attempts.delete(doc);
  doc.markSaved(next, texts);
  await clearPending(store, manifestText);
  if (await mayCollect(store)) {
    const keep = await liveBlobs(store, next);
    if (keep) for (const k of new Set(obsolete)) if (!keep.has(k)) await store.delete(k);
  }
  return {
    generation: next.generation,
    written: dirty,
    bytes,
    ms: performance.now() - t0,
  };
}

export interface OpenReport {
  recovery: 'none' | 'rolled-forward' | 'rolled-back';
  /** Unreferenced blobs removed after an interrupted save. */
  orphans: number;
}
/** Finish or discard a journal left by an interrupted save. Call with exclusive access only. */
/** How long a journal may belong to a save still running in another session, when the store
 * cannot lock across sessions. */
export const LIVE_JOURNAL_MS = 120_000;
async function recover(store: WorldStore, own?: string): Promise<OpenReport['recovery'] | 'busy'> {
  const pendingText = await store.get('pending');
  if (pendingText === undefined) return 'none';
  refuseNewerWorld(pendingText, await store.get('manifest'));
  if (store.sharedLock === false && pendingText !== own) {
    try {
      const at = Date.parse((JSON.parse(pendingText) as WorldManifest).savedAt ?? '');
      if (Date.now() - at < LIVE_JOURNAL_MS) return 'busy';
    } catch {
      // Unreadable: recover it now.
    }
  }
  const manifestText = await store.get('manifest');
  let complete = false;
  if (pendingText !== own)
    try {
      const pending = validateManifest(JSON.parse(pendingText));
      const stored = manifestText === undefined ? null : manifestState(JSON.parse(manifestText) as WorldManifest);
      // Only the direct successor of the committed state may be rolled forward.
      complete =
        pendingText === manifestText ||
        (pending.generation === (stored?.generation ?? 0) + 1 && pending.id === (stored ? stored.id : pending.id));
      for (const e of pending.tiles) {
        if (!complete) break;
        const text = await store.get(blobOf(e));
        if (text === undefined || contentHash(text) !== e.rev) complete = false;
      }
      // Model blobs are content-addressed; loading verifies their full checksum. Models the
      // committed manifest already lists were checked when it was written.
      const had = new Set(
        manifestText === undefined ? [] : ((JSON.parse(manifestText) as WorldManifest).assets ?? []).map((a) => a.id),
      );
      for (const a of pending.assets ?? []) {
        if (!complete) break;
        if (had.has(a.id)) continue;
        const text = await store.get(assetKey(a.id));
        if (text === undefined || decodedSize(text) !== a.bytes) complete = false;
      }
    } catch {
      complete = false;
    }
  let recovery: OpenReport['recovery'] = 'none';
  if (complete && pendingText !== manifestText) {
    // A new generation may have committed during the asynchronous blob checks.
    const expected = manifestText === undefined ? null : manifestState(JSON.parse(manifestText) as WorldManifest);
    recovery = (await commitManifest(store, pendingText, expected)) === true ? 'rolled-forward' : 'rolled-back';
  } else if (!complete) recovery = 'rolled-back';
  await clearPending(store, pendingText);
  return recovery;
}
/** Read the committed manifest, finishing or discarding an interrupted save first. */
export async function openWorld(store: WorldStore): Promise<{ doc: WorldDocument; report: OpenReport } | undefined> {
  return withExclusive(store, async () => {
    const recovered = await recover(store);
    const busy = recovered === 'busy';
    const recovery = busy ? 'none' : recovered;
    const manifestText = await store.get('manifest');
    if (manifestText === undefined) return undefined;
    const manifest = validateManifest(JSON.parse(manifestText));
    let orphans = 0;
    // While another session may be writing tiles, none of them are orphans yet.
    if (!busy && (await mayCollect(store))) {
      const live = await liveBlobs(store, manifest);
      for (const k of live ? [...(await store.keys('tile:')), ...(await store.keys('asset:'))] : [])
        if (!live!.has(k)) {
          await store.delete(k);
          orphans++;
        }
    }
    return { doc: new WorldDocument(manifest), report: { recovery, orphans } };
  });
}
/** Read one committed tile into the document (no-op when already loaded). */
export async function loadTile(store: WorldStore, doc: WorldDocument, key: TileKey) {
  const have = doc.loaded(key);
  if (have) return have;
  const e = doc.manifest.tiles.find((t) => tileKey(t.x, t.z) === key);
  if (!e) return undefined;
  if (!e.rev) return doc.loaded(key);
  const text = await store.get(blobOf(e));
  if (text === undefined) throw Error('Missing tile data ' + key);
  if (contentHash(text) !== e.rev) throw Error('Corrupt tile ' + key);
  return doc.loaded(key) ?? doc.attach(decodeTile(text), text);
}
/**
 * Bring a GLB into a world: verify it, store it once under its content ID and make it known to
 * the document. The blob is written right away, so it survives a closed tab; until an object
 * uses it and a save lists it, it is unreferenced and a later open collects it. Importing a
 * model the world already has returns the existing entry, and repairs its stored copy.
 */
export async function stageAsset(store: WorldStore, doc: WorldDocument, name: string, data: ArrayBuffer) {
  const id = await verifyAsset(data);
  const known = doc.asset(id);
  const text = encodeAsset(data);
  const entry = { id, name: (known?.name ?? name).trim().slice(0, ASSET_LIMITS.nameLength) || 'Model', bytes: data.byteLength };
  await store.put(assetKey(id), text);
  doc.addAsset(entry, text);
  return { entry: doc.asset(id)!, duplicate: !!known };
}
/** Read a model's GLB bytes, verified against its content ID. Throws AssetError when the data
 * is missing or damaged; tiles that use it still load and keep the reference. */
export async function loadAsset(store: WorldStore, doc: WorldDocument | undefined, id: string) {
  const name = doc?.asset(id)?.name ?? id.slice(0, 12);
  const text = doc?.pendingAssets.get(id) ?? (await store.get(assetKey(id)));
  if (text === undefined) throw new AssetError(`Model ${name} is missing from this world's storage`, id);
  let data: ArrayBuffer;
  try {
    data = decodeAsset(text, id);
  } catch {
    throw new AssetError(`Model ${name} is damaged in storage`, id);
  }
  try {
    await verifyAsset(data, id);
  } catch (e) {
    throw new AssetError(`Model ${name} is damaged in storage (${(e as Error).message})`, id);
  }
  return data;
}

/** Create and commit a world from tiles in memory, e.g. a sample or an imported scene.
 * Replaces anything in the store, but only once the new world is committed: a full disk or a closed tab leaves the
 * old one. A tab that still has the old world open gets a conflict. */
export async function createWorld(
  store: WorldStore,
  name: string,
  tiles: StudioTile[],
  spawn: [number, number] = [0, 5],
  /** Models the tiles use, with their base64 data. */
  assets: { entry: AssetEntry; data: string }[] = [],
) {
  return withExclusive(store, async () => {
    await recover(store).catch(() => {}); // The old world, whole, is what a failure must leave.
    const manifest: WorldManifest = {
      format: WORLD_FORMAT,
      id: newWorldId(),
      name,
      generation: 0,
      spawn,
      tiles: tiles.map((t) => ({ x: t.x, z: t.z, rev: '', bytes: 0, nodes: 0 })),
    };
    const doc = new WorldDocument(manifest);
    for (const a of assets) doc.addAsset(a.entry, a.data);
    for (const t of tiles) doc.attach(t, null);
    try {
      JSON.parse((await store.get('manifest')) ?? 'null');
    } catch {
      await store.delete('manifest'); // Not a world any version can open.
    }
    const report = await saveLocked(store, doc, true);
    const keep = new Set(['manifest', ...doc.manifest.tiles.map(blobOf), ...(doc.manifest.assets ?? []).map((a) => assetKey(a.id))]);
    for (const k of await store.keys('')) if (!keep.has(k)) await store.delete(k);
    return { doc, report };
  });
}

/**
 * Unsaved edits that could not be committed, kept beside the world so closing or losing the tab
 * does not lose them. `manifest` is the snapshot; tiles in `texts` are the edited ones and every
 * other tile is the committed blob it names, which garbage collection keeps while the stash exists.
 */
export interface WorldStash {
  format: 'fresnel-world-stash';
  session: string;
  saved: string;
  reason: string;
  manifest: WorldManifest;
  texts: [TileKey, string][];
}
export async function writeStash(store: WorldStore, doc: WorldDocument, session: string, reason: string) {
  const snap = doc.snapshot();
  // The backup must not depend on this tab's memory: store models that only live here.
  for (const [id, text] of snap.assetTexts ?? []) await store.put(assetKey(id), text);
  const stash: WorldStash = {
    format: 'fresnel-world-stash',
    session,
    saved: new Date().toISOString(),
    reason,
    manifest: snap.manifest,
    texts: snap.dirty.map((k) => [k, snap.texts.get(k)!]),
  };
  await store.put('stash:' + session, JSON.stringify(stash));
  return stash;
}
export async function readStashes(store: WorldStore) {
  const out: WorldStash[] = [];
  for (const key of await store.keys('stash:')) {
    try {
      const s = JSON.parse((await store.get(key))!) as WorldStash;
      if (s.format === 'fresnel-world-stash' && 'stash:' + s.session === key) {
        validateManifest(s.manifest);
        out.push(s);
      }
    } catch {
      // Ignore unreadable stashes; dropStash removes them.
    }
  }
  return out;
}
export const dropStash = (store: WorldStore, session: string) => store.delete('stash:' + session);
/** A stash as a snapshot, ready for exportWorld or copyWorld. */
export function stashSnapshot(stash: WorldStash): WorldSnapshot {
  return {
    manifest: structuredClone(stash.manifest),
    texts: new Map(stash.texts),
    dirty: stash.texts.map(([k]) => k),
  };
}

/** A single-scene project becomes tile 0,0 with the same patch and coordinates. Roots placed
 * beyond the 40 m patch move, with their subtrees and IDs, to new flat tiles whose borders
 * copy tile 0,0, so nothing is dropped. */
export function worldFromScene(scene: SceneDocument, name = 'Imported scene') {
  encodeScene(scene);
  const nodes = structuredClone(scene.nodes);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const rootOf = (n: SceneNode): SceneNode => (n.parent === null ? n : rootOf(byId.get(n.parent)!));
  const tiles = new Map<TileKey, StudioTile>([
    [
      '0,0',
      {
        x: 0,
        z: 0,
        ...(scene.music ? { music: structuredClone(scene.music) } : {}),
        terrain: structuredClone(scene.terrain ?? flatPatch()),
        nodes: [],
      },
    ],
  ]);
  for (const n of nodes) {
    const root = rootOf(n);
    const [tx, tz] = tileAt(root.position[0], root.position[2]);
    const key = tileKey(tx, tz);
    if (!tiles.has(key)) tiles.set(key, emptyTile(tx, tz));
    tiles.get(key)!.nodes.push(n);
  }
  const origin = tiles.get('0,0')!;
  for (const t of tiles.values()) if (t !== origin) inheritBorders(t, (k) => (k === '0,0' ? origin : undefined));
  const list = [...tiles.values()];
  for (const t of list) validateTile(t);
  return {
    tiles: list,
    spawn: (scene.spawn ?? [0, 5]) as [number, number],
    name,
  };
}
/** Tile 0,0 back to a single-scene document, for export to the classic editor. */
export function sceneFromTile(tile: StudioTile, spawn?: [number, number]): SceneDocument {
  const ox = tile.x * tileSize,
    oz = tile.z * tileSize;
  const local = spawn && Math.max(Math.abs(spawn[0] - ox), Math.abs(spawn[1] - oz)) <= span / 2;
  const doc: SceneDocument = {
    version: 1,
    ...(tile.music ? { music: structuredClone(tile.music) } : {}),
    terrain: structuredClone(tile.terrain),
    ...(local ? { spawn: [spawn![0] - ox, spawn![1] - oz] as [number, number] } : {}),
    nodes: structuredClone(tile.nodes),
  };
  for (const n of doc.nodes) if (n.parent === null) ((n.position[0] -= ox), (n.position[2] -= oz));
  encodeScene(doc);
  return doc;
}

/** Report any shared border vertex whose height or paint differs between neighbors. */
export function seamErrors(tiles: Iterable<StudioTile>) {
  const map = new Map<TileKey, StudioTile>();
  for (const t of tiles) map.set(tileKey(t.x, t.z), t);
  const errors: string[] = [];
  for (const t of map.values()) {
    const east = map.get(tileKey(t.x + 1, t.z)),
      south = map.get(tileKey(t.x, t.z + 1));
    for (let k = 0; k <= segments; k++) {
      if (east) {
        const a = k * stride + segments,
          b = k * stride;
        if (t.terrain.heights[a] !== east.terrain.heights[b] || t.terrain.paint[a] !== east.terrain.paint[b])
          errors.push(`${tileKey(t.x, t.z)}|east row ${k}`);
      }
      if (south) {
        const a = segments * stride + k,
          b = k;
        if (t.terrain.heights[a] !== south.terrain.heights[b] || t.terrain.paint[a] !== south.terrain.paint[b])
          errors.push(`${tileKey(t.x, t.z)}|south col ${k}`);
      }
    }
  }
  return errors;
}
