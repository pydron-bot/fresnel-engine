/**
 * Quadtree CDLOD Terrain & Sparse Terrain Virtual Texturing (`src/world/terrainLod.ts`) for Fresnel Engine (`v3.4.0`):
 *  - `QuadtreeTerrain`: Screen-space-error adaptive quadtree subdivision producing leaf LOD patches around the camera
 *    (drastically cuts far-terrain triangle count while keeping near ground razor sharp!)
 *  - `TerrainVirtualTexture`: Sparse LRU virtual-texture page cache (`atlasPages × tileSize`) with dynamic page baking
 *    and indirection `DataTexture` lookup!
 */
import * as THREE from 'three';

export interface QuadtreeNode {
  cx: number;
  cz: number;
  size: number;
  lod: number;
}

export interface QuadtreeTerrainOptions {
  worldSize?: number;
  maxDepth?: number;
  patchGrid?: number;
  splitFactor?: number;
  heightAt: (x: number, z: number) => number;
  /** Optional material for all patches (caller keeps ownership). Defaults to a neutral grass PBR material. */
  material?: THREE.MeshStandardMaterial;
}

export class QuadtreeTerrain {
  readonly group = new THREE.Group();
  readonly worldSize: number;
  readonly maxDepth: number;
  readonly splitFactor: number;
  private readonly heightAt: (x: number, z: number) => number;
  private readonly patchGeo: THREE.PlaneGeometry;
  private readonly patchMat: THREE.MeshStandardMaterial;
  private readonly pool: THREE.Mesh[] = [];
  private readonly ownsMaterial: boolean;
  activeLeafCount = 0;

  constructor(scene: THREE.Scene, opts: QuadtreeTerrainOptions) {
    this.worldSize = opts.worldSize ?? 256;
    this.maxDepth = Math.max(1, Math.min(6, opts.maxDepth ?? 4));
    this.splitFactor = opts.splitFactor ?? 2.1;
    this.heightAt = opts.heightAt;

    const segs = Math.max(4, Math.min(32, opts.patchGrid ?? 16));
    this.patchGeo = new THREE.PlaneGeometry(1, 1, segs, segs);
    this.patchGeo.rotateX(-Math.PI * 0.5);
    this.ownsMaterial = !opts.material;
    this.patchMat = opts.material ?? new THREE.MeshStandardMaterial({
      color: 0x627358,
      roughness: 0.88,
      metalness: 0.04,
      flatShading: false,
    });
    scene.add(this.group);
  }

  /** Pure quadtree leaf subdivision query (CPU fast, unit-testable). */
  selectLeaves(camX: number, camY: number, camZ: number): QuadtreeNode[] {
    const out: QuadtreeNode[] = [];
    const visit = (cx: number, cz: number, size: number, depth: number) => {
      const dist = Math.hypot(cx - camX, camY - this.heightAt(cx, cz), cz - camZ);
      if (depth < this.maxDepth && dist < size * this.splitFactor) {
        const half = size * 0.5;
        const q = half * 0.5;
        visit(cx - q, cz - q, half, depth + 1);
        visit(cx + q, cz - q, half, depth + 1);
        visit(cx - q, cz + q, half, depth + 1);
        visit(cx + q, cz + q, half, depth + 1);
      } else {
        out.push({ cx, cz, size, lod: this.maxDepth - depth });
      }
    };
    visit(0, 0, this.worldSize, 0);
    return out;
  }

  /** Rebuild visible terrain patches around the camera. */
  update(cameraPos: THREE.Vector3): number {
    const leaves = this.selectLeaves(cameraPos.x, cameraPos.y, cameraPos.z);
    this.activeLeafCount = leaves.length;

    while (this.pool.length < leaves.length) {
      const g = this.patchGeo.clone();
      const m = new THREE.Mesh(g, this.patchMat);
      m.receiveShadow = true;
      this.group.add(m);
      this.pool.push(m);
    }

    for (let i = 0; i < this.pool.length; i++) {
      const m = this.pool[i];
      if (i >= leaves.length) {
        m.visible = false;
        continue;
      }
      const leaf = leaves[i];
      m.visible = true;
      m.position.set(leaf.cx, 0, leaf.cz);
      const pos = m.geometry.attributes.position as THREE.BufferAttribute;
      const basePos = this.patchGeo.attributes.position as THREE.BufferAttribute;
      for (let v = 0; v < pos.count; v++) {
        const lx = basePos.getX(v) * leaf.size;
        const lz = basePos.getZ(v) * leaf.size;
        pos.setXYZ(v, lx, this.heightAt(leaf.cx + lx, leaf.cz + lz), lz);
      }
      pos.needsUpdate = true;
      m.geometry.computeVertexNormals();
    }
    return leaves.length;
  }

  get material(): THREE.MeshStandardMaterial {
    return this.patchMat;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const m of this.pool) m.geometry.dispose();
    this.patchGeo.dispose();
    if (this.ownsMaterial) this.patchMat.dispose();
  }
}

export interface VtPageEntry {
  key: string;
  slotX: number;
  slotY: number;
  lastUsed: number;
}

/** Sparse LRU Terrain Virtual Texture page cache with indirection table `DataTexture`. */
export class TerrainVirtualTexture {
  readonly gridPages: number;
  readonly atlasPages: number;
  readonly tileSize: number;
  readonly atlasTexture: THREE.DataTexture;
  readonly indirectionTexture: THREE.DataTexture;

  private readonly atlasData: Uint8Array;
  private readonly indirData: Uint8Array;
  private readonly pages = new Map<string, VtPageEntry>();
  private tick = 0;
  private freeSlot = 0;

  constructor(opts: { gridPages?: number; atlasPages?: number; tileSize?: number } = {}) {
    this.gridPages = Math.max(4, opts.gridPages ?? 16);
    this.atlasPages = Math.max(2, opts.atlasPages ?? 4);
    this.tileSize = Math.max(16, opts.tileSize ?? 64);

    const atlasPx = this.atlasPages * this.tileSize;
    this.atlasData = new Uint8Array(atlasPx * atlasPx * 4);
    this.atlasTexture = new THREE.DataTexture(this.atlasData, atlasPx, atlasPx, THREE.RGBAFormat);
    this.atlasTexture.colorSpace = THREE.SRGBColorSpace;
    this.atlasTexture.minFilter = THREE.LinearFilter;
    this.atlasTexture.magFilter = THREE.LinearFilter;
    this.atlasTexture.needsUpdate = true;

    this.indirData = new Uint8Array(this.gridPages * this.gridPages * 4);
    this.indirectionTexture = new THREE.DataTexture(this.indirData, this.gridPages, this.gridPages, THREE.RGBAFormat);
    this.indirectionTexture.minFilter = THREE.NearestFilter;
    this.indirectionTexture.magFilter = THREE.NearestFilter;
    this.indirectionTexture.needsUpdate = true;
  }

  get residentPages(): number {
    return this.pages.size;
  }

  /** Request a virtual terrain page `(px, py)` and bake it on demand using an LRU slot policy. */
  requestPage(
    px: number,
    py: number,
    bakePixel: (u: number, v: number) => [number, number, number],
  ): VtPageEntry {
    this.tick++;
    const cx = THREE.MathUtils.clamp(Math.floor(px), 0, this.gridPages - 1);
    const cy = THREE.MathUtils.clamp(Math.floor(py), 0, this.gridPages - 1);
    const key = `${cx},${cy}`;
    const existing = this.pages.get(key);
    if (existing) {
      existing.lastUsed = this.tick;
      return existing;
    }

    const totalSlots = this.atlasPages * this.atlasPages;
    let slotX: number;
    let slotY: number;
    if (this.freeSlot < totalSlots) {
      slotX = this.freeSlot % this.atlasPages;
      slotY = Math.floor(this.freeSlot / this.atlasPages);
      this.freeSlot++;
    } else {
      // Evict least-recently-used page
      let oldest: VtPageEntry | null = null;
      for (const e of this.pages.values()) {
        if (!oldest || e.lastUsed < oldest.lastUsed) oldest = e;
      }
      slotX = oldest!.slotX;
      slotY = oldest!.slotY;
      this.pages.delete(oldest!.key);
    }

    const atlasPx = this.atlasPages * this.tileSize;
    for (let y = 0; y < this.tileSize; y++) {
      for (let x = 0; x < this.tileSize; x++) {
        const u = (cx + x / this.tileSize) / this.gridPages;
        const v = (cy + y / this.tileSize) / this.gridPages;
        const [r, g, b] = bakePixel(u, v);
        const ax = slotX * this.tileSize + x;
        const ay = slotY * this.tileSize + y;
        const i = (ay * atlasPx + ax) * 4;
        this.atlasData[i] = r;
        this.atlasData[i + 1] = g;
        this.atlasData[i + 2] = b;
        this.atlasData[i + 3] = 255;
      }
    }
    this.atlasTexture.needsUpdate = true;

    const ii = (cy * this.gridPages + cx) * 4;
    this.indirData[ii] = Math.round((slotX / this.atlasPages) * 255);
    this.indirData[ii + 1] = Math.round((slotY / this.atlasPages) * 255);
    this.indirData[ii + 2] = 255;
    this.indirData[ii + 3] = 255;
    this.indirectionTexture.needsUpdate = true;

    const entry: VtPageEntry = { key, slotX, slotY, lastUsed: this.tick };
    this.pages.set(key, entry);
    return entry;
  }

  dispose(): void {
    this.atlasTexture.dispose();
    this.indirectionTexture.dispose();
  }
}
