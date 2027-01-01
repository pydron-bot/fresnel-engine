/**
 * Batched persistent placed-decal manager (`PlacedDecalSet`).
 * Clips decals once at placement against target geometry, layer-sorts them, and merges all decals sharing an atlas
 * into a single draw call.
 */
import * as THREE from 'three/webgpu';
import { clipMeshesToDecalBox, type ClipOptions } from './clip';
import { createPlacedDecalMaterial, type PlacedDecalMaterialOptions } from './material';
import {
  hexToLinearRgb,
  parsePlacedDecalFile,
  PLACED_DECAL_SCHEMA_VERSION,
  type PlacedDecalAtlas,
  type PlacedDecalEntry,
  type PlacedDecalFile,
  type PlacedDecalSpec,
} from './schema';

export interface PlacedDecalStats {
  readonly count: number;
  readonly triangles: number;
  readonly vertices: number;
  readonly drawCalls: number;
  readonly geometryBytes: number;
}

/** Wrap a single user-supplied picture as a 1×1 {@link PlacedDecalAtlas} (zero extra packer needed). */
export function singleImageAtlas(
  id: string,
  albedo: string,
  normal: string | null = null,
  roughness: string | null = null,
  defaultSize?: readonly [number, number, number],
): PlacedDecalAtlas {
  return {
    id,
    albedo,
    normal,
    roughness,
    cols: 1,
    rows: 1,
    entries: [{ id, col: 0, row: 0, ...(defaultSize ? { defaultSize } : {}) }],
  };
}

interface StoredDecal {
  readonly spec: PlacedDecalSpec;
  readonly entry: PlacedDecalEntry;
  readonly geo: ReturnType<typeof clipMeshesToDecalBox>;
}

export class PlacedDecalSet {
  readonly mesh: THREE.Mesh;
  readonly wetness: { value: number };
  private readonly atlas: PlacedDecalAtlas;
  private readonly entryMap = new Map<string, PlacedDecalEntry>();
  private readonly items = new Map<string, StoredDecal>();
  private dirty = false;
  private statsCache: PlacedDecalStats = { count: 0, triangles: 0, vertices: 0, drawCalls: 0, geometryBytes: 0 };

  constructor(atlas: PlacedDecalAtlas, materialOpts: PlacedDecalMaterialOptions) {
    this.atlas = atlas;
    for (const e of atlas.entries) this.entryMap.set(e.id, e);
    const { material, wetness } = createPlacedDecalMaterial(materialOpts);
    this.wetness = wetness;
    const geo = new THREE.BufferGeometry();
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.name = `fe-placed-decals-${atlas.id}`;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
  }

  /** Place a single decal clipped onto `targets`. Replaces any existing decal with the same `id`. */
  place(spec: PlacedDecalSpec, targets: readonly THREE.Object3D[], opts?: ClipOptions): number {
    const entry = this.entryMap.get(spec.kind);
    if (!entry) throw new Error(`Unknown decal kind "${spec.kind}" for atlas "${this.atlas.id}".`);
    const geo = clipMeshesToDecalBox(targets, spec, opts);
    if (geo.triangleCount === 0) return 0;
    this.items.set(spec.id, { spec, entry, geo });
    this.dirty = true;
    return geo.triangleCount;
  }

  /** Validate & place every decal listed in a v1 JSON document. Returns total clipped triangles. */
  loadJSON(raw: unknown, targets: readonly THREE.Object3D[], opts?: ClipOptions): number {
    const file = parsePlacedDecalFile(raw);
    let total = 0;
    for (const spec of file.decals) {
      if (this.entryMap.has(spec.kind)) total += this.place(spec, targets, opts);
    }
    this.rebuild();
    return total;
  }

  /** Remove one placed decal by ID. */
  remove(id: string): boolean {
    const ok = this.items.delete(id);
    if (ok) this.dirty = true;
    return ok;
  }

  /** Remove all placed decals. */
  clear(): void {
    this.items.clear();
    this.dirty = true;
    this.rebuild();
  }

  /** Rebuild the merged single-draw geometry sorted by `layer` ascending. */
  rebuild(): PlacedDecalStats {
    if (!this.dirty && this.mesh.geometry.getAttribute('position')) return this.statsCache;
    this.dirty = false;
    const sorted = [...this.items.values()].sort((a, b) => (a.spec.layer ?? 0) - (b.spec.layer ?? 0) || a.spec.id.localeCompare(b.spec.id));
    let verts = 0;
    for (const it of sorted) verts += it.geo.vertexCount;
    const oldGeo = this.mesh.geometry;
    if (verts === 0) {
      this.mesh.geometry = new THREE.BufferGeometry();
      oldGeo.dispose();
      this.mesh.visible = false;
      this.statsCache = { count: 0, triangles: 0, vertices: 0, drawCalls: 0, geometryBytes: 0 };
      return this.statsCache;
    }

    const pos = new Float32Array(verts * 3);
    const nrm = new Float32Array(verts * 3);
    const uv = new Float32Array(verts * 2);
    const cell = new Float32Array(verts * 4);
    const tint = new Float32Array(verts * 4);
    const params = new Float32Array(verts * 2);
    const fade = new Float32Array(verts * 2);

    const uScale = 1 / this.atlas.cols;
    const vScale = 1 / this.atlas.rows;
    let cursor = 0;
    for (const { spec, entry, geo } of sorted) {
      pos.set(geo.positions, cursor * 3);
      nrm.set(geo.normals, cursor * 3);
      uv.set(geo.uvs, cursor * 2);
      const u0 = entry.col * uScale;
      // Row 0 is top of image (WebGL/WebGPU flipY=true maps top row to high V)
      const v0 = 1 - (entry.row + 1) * vScale;
      const [r, g, b] = hexToLinearRgb(spec.tint ?? '#ffffff');
      const op = spec.opacity ?? 1;
      const wear = spec.wear ?? 0;
      const seed = spec.seed ?? 1;
      const fs = spec.fadeStart ?? 28;
      const fe = spec.fadeEnd ?? 48;
      for (let i = 0; i < geo.vertexCount; i++) {
        const vi = cursor + i;
        cell[vi * 4] = u0;
        cell[vi * 4 + 1] = v0;
        cell[vi * 4 + 2] = uScale;
        cell[vi * 4 + 3] = vScale;
        tint[vi * 4] = r;
        tint[vi * 4 + 1] = g;
        tint[vi * 4 + 2] = b;
        tint[vi * 4 + 3] = op;
        params[vi * 2] = wear;
        params[vi * 2 + 1] = seed;
        fade[vi * 2] = fs;
        fade[vi * 2 + 1] = fe;
      }
      cursor += geo.vertexCount;
    }

    const nextGeo = new THREE.BufferGeometry();
    nextGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    nextGeo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    nextGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    nextGeo.setAttribute('aDecalCell', new THREE.BufferAttribute(cell, 4));
    nextGeo.setAttribute('aDecalTint', new THREE.BufferAttribute(tint, 4));
    nextGeo.setAttribute('aDecalParams', new THREE.BufferAttribute(params, 2));
    nextGeo.setAttribute('aDecalFade', new THREE.BufferAttribute(fade, 2));
    nextGeo.computeBoundingSphere();

    this.mesh.geometry = nextGeo;
    oldGeo.dispose();
    this.mesh.visible = true;
    const bytes = pos.byteLength + nrm.byteLength + uv.byteLength + cell.byteLength + tint.byteLength + params.byteLength + fade.byteLength;
    this.statsCache = { count: sorted.length, triangles: verts / 3, vertices: verts, drawCalls: 1, geometryBytes: bytes };
    return this.statsCache;
  }

  /** Serialize active decals back into the plain shared v1 JSON format. */
  toJSON(): PlacedDecalFile {
    return {
      version: PLACED_DECAL_SCHEMA_VERSION,
      atlas: this.atlas,
      decals: [...this.items.values()].map((x) => x.spec),
    };
  }

  stats(): PlacedDecalStats {
    if (this.dirty) this.rebuild();
    return this.statsCache;
  }

  dispose(): void {
    this.items.clear();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
